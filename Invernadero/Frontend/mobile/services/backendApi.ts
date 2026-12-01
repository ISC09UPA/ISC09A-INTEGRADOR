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

/** Se ejecuta cuando la API responde 401 con un token (sesión vencida o cuenta desactivada). */
export function siNoAutorizado(fn: () => void): void {
  alNoAutorizado = fn;
}
const TIMEOUT_SUBIDA_MS = 60_000;

export class BackendApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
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
async function detalleDeError(response: Response): Promise<string> {
  let detalle = `La API respondió HTTP ${response.status}.`;
  const contentType = response.headers.get('content-type') ?? '';

  try {
    if (contentType.includes('application/json')) {
      const problema = (await response.json()) as { title?: string; detail?: string } | null;
      detalle = problema?.detail ?? problema?.title ?? detalle;
    } else {
      const texto = await response.text();
      if (texto.trim()) detalle = texto;
    }
  } catch {
    // Cuerpo ilegible: se conserva el mensaje con el código HTTP.
  }

  if (response.status === 403) {
    detalle = 'Tu rol no tiene permiso para esta acción.';
  }
  return detalle;
}

export async function solicitarApi<T>(path: string, init?: RequestInit): Promise<T> {
  const esSubida = init?.body instanceof FormData;

  const response = await peticion(
    path,
    {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(tokenSesion ? { Authorization: `Bearer ${tokenSesion}` } : {}),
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
    throw new BackendApiError(await detalleDeError(response), response.status);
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
    { headers: { Accept: 'text/csv' } },
    TIMEOUT_CONSULTA_MS,
  );

  if (!response.ok) {
    throw new BackendApiError(
      `La API no pudo exportar el CSV (HTTP ${response.status}).`,
      response.status,
    );
  }

  return response.text();
}