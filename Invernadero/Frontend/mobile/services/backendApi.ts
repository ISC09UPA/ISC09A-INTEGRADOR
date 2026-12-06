const configuredBaseUrl = process.env.EXPO_PUBLIC_TELEMETRIA_API_URL?.trim();

export const backendApiEnabled = Boolean(configuredBaseUrl);

const baseUrl = configuredBaseUrl?.replace(/\/+$/, '');

/** URL base de la API (sin / final), o undefined si no está configurada. */
export const urlBaseApi = baseUrl;

const TIMEOUT_CONSULTA_MS = 15_000;

// ── Sesión: el JWT de /api/Auth/login va en cada petición ────────────────
let tokenSesion: string | null = null;
let alNoAutorizado: (() => void) | null = null;

/** Lo llama authService al iniciar/restaurar/cerrar sesión. */
export function fijarTokenSesion(token: string | null): void {
  tokenSesion = token;
}

/** Encabezado Authorization de la sesión (vacío si no hay sesión). */
export function encabezadoSesion(): Record<string, string> {
  return tokenSesion ? { Authorization: `Bearer ${tokenSesion}` } : {};
}

/** Imagen protegida de la API: el token se agrega al mostrarla, nunca se guarda en los datos (que van a SQLite). */
export function conSesion<T extends { uri: string }>(fuente: T): T & { headers: Record<string, string> } {
  return { ...fuente, headers: encabezadoSesion() };
}

/** Se ejecuta cuando la API responde 401 con un token (sesión vencida o cuenta desactivada). */
export function siNoAutorizado(fn: () => void): void {
  alNoAutorizado = fn;
}
const TIMEOUT_SUBIDA_MS = 60_000;

export class BackendApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    /** Cuerpo ProblemDetails de la respuesta (ej. reenviarEnSegundos), si lo hubo. */
    public readonly datos?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'BackendApiError';
  }
}

/** Petición con timeout y mensajes de error unificados. */
async function peticion(
  path: string,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> {
  if (!baseUrl) {
    throw new BackendApiError(
      'Configura EXPO_PUBLIC_TELEMETRIA_API_URL para conectar con la API.',
    );
  }

  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), timeoutMs);

  try {
    return await fetch(`${baseUrl}${path}`, { ...init, signal: controlador.signal });
  } catch (error) {
    const detalle =
      error instanceof Error && error.name === 'AbortError'
        ? 'La API tardó demasiado en responder.'
        : error instanceof Error
          ? error.message
          : 'Error de red desconocido.';
    throw new BackendApiError(
      `No se pudo conectar con la API (${baseUrl}). Verifica la URL, la red y que el Backend esté iniciado. ${detalle}`,
    );
  } finally {
    clearTimeout(temporizador);
  }
}

/** Extrae un mensaje legible de una respuesta de error (sin lanzar si el cuerpo no es válido). */
/** Primer mensaje de un ValidationProblemDetails ({ errors: { Campo: ["mensaje"] } }). */
export function primerErrorDeValidacion(problema: Record<string, unknown> | null | undefined): string | undefined {
  const errores = problema?.errors;
  if (!errores || typeof errores !== 'object') return undefined;
  for (const mensajes of Object.values(errores as Record<string, unknown>)) {
    if (Array.isArray(mensajes) && typeof mensajes[0] === 'string') return mensajes[0];
  }
  return undefined;
}

async function detalleDeError(
  response: Response,
): Promise<{ detalle: string; datos?: Record<string, unknown> }> {
  let detalle = `La API respondió HTTP ${response.status}.`;
  let datos: Record<string, unknown> | undefined;
  const contentType = response.headers.get('content-type') ?? '';

  try {
    if (contentType.includes('json')) {
      const problema = (await response.json()) as ({ title?: string; detail?: string } & Record<string, unknown>) | null;
      datos = problema ?? undefined;
      // detail (ProblemDetails) o el primer error de validación (p. ej. "Esa contraseña es de las más usadas…")
      detalle = problema?.detail ?? primerErrorDeValidacion(problema) ?? problema?.title ?? detalle;
    } else {
      const texto = await response.text();
      if (texto.trim()) detalle = texto;
    }
  } catch {
    // Cuerpo ilegible: se conserva el mensaje con el código HTTP.
  }

  // Si la API no explicó el 403 (p. ej. la política de roles), un mensaje genérico; si lo explicó, se respeta
  if (response.status === 403 && !datos?.detail) {
    detalle = 'Tu rol no tiene permiso para esta acción.';
  }
  return { detalle, datos };
}

export async function solicitarApi<T>(path: string, init?: RequestInit): Promise<T> {
  const esSubida = init?.body instanceof FormData;

  const response = await peticion(
    path,
    {
      ...init,
      headers: {
        Accept: 'application/json',
        ...encabezadoSesion(),
        ...(init?.body && !esSubida ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    },
    esSubida ? TIMEOUT_SUBIDA_MS : TIMEOUT_CONSULTA_MS,
  );

  if (!response.ok) {
    if (response.status === 401 && tokenSesion && !path.startsWith('/api/Auth/login')) {
      alNoAutorizado?.();
      throw new BackendApiError('Tu sesión expiró. Vuelve a iniciar sesión.', 401);
    }
    const { detalle, datos } = await detalleDeError(response);
    throw new BackendApiError(detalle, response.status, datos);
  }

  // 204 No Content: no hay cuerpo que leer
  if (response.status === 204) return undefined as T;

  try {
    return (await response.json()) as T;
  } catch {
    throw new BackendApiError(
      'La API devolvió una respuesta que no se pudo leer.',
      response.status,
    );
  }
}

export async function descargarCsvApi(path: string): Promise<string> {
  const response = await peticion(
    path,
    { headers: { Accept: 'text/csv', ...encabezadoSesion() } },
    TIMEOUT_CONSULTA_MS,
  );

  if (!response.ok) {
    if (response.status === 401 && tokenSesion) {
      alNoAutorizado?.();
      throw new BackendApiError('Tu sesión expiró. Vuelve a iniciar sesión.', 401);
    }
    throw new BackendApiError(
      `La API no pudo exportar el CSV (HTTP ${response.status}).`,
      response.status,
    );
  }

  return response.text();
}