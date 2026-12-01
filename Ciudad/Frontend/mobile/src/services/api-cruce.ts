import { API_URL, TIEMPO_ESPERA_MS } from '@/constants/api';
import type {
  ColorAccesoDto,
  CrearUsuarioDto,
  EmergenciaDto,
  EstadoCruceDto,
  EstadoPublicoDto,
  ModoOperacion,
  ResumenEstadisticasDto,
  SesionDto,
  SolicitudEmergenciaDto,
  TraficoPublicoDto,
  UsuarioDto,
} from '@/types/cruce';

/** Error de la API con el mensaje que el backend manda en "detail". */
export class ErrorApi extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.name = 'ErrorApi';
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Sesion: el token del login viaja en cada peticion ("Authorization: Bearer").
// Si el backend contesta 401 (token vencido, usuario borrado, backend
// reiniciado sin Jwt:Clave fija) se avisa a use-sesion para volver al login.
// ---------------------------------------------------------------------------

let tokenActual: string | null = null;
let alExpirarSesion: (() => void) | null = null;

export function establecerToken(token: string | null) {
  tokenActual = token;
}

export function alPerderSesion(callback: (() => void) | null) {
  alExpirarSesion = callback;
}

async function pedir<T>(ruta: string, opciones: RequestInit = {}): Promise<T> {
  const control = new AbortController();
  const temporizador = setTimeout(() => control.abort(), TIEMPO_ESPERA_MS);

  let respuesta: Response;
  try {
    respuesta = await fetch(`${API_URL}${ruta}`, {
      ...opciones,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(tokenActual ? { Authorization: `Bearer ${tokenActual}` } : {}),
        ...opciones.headers,
      },
      signal: control.signal,
    });
  } catch {
    throw new ErrorApi(`No se pudo conectar con el servidor (${API_URL}).`, null);
  } finally {
    clearTimeout(temporizador);
  }

  if (respuesta.status === 401 && tokenActual) {
    alExpirarSesion?.();
    throw new ErrorApi('Tu sesión terminó. Inicia sesión de nuevo.', 401);
  }

  if (respuesta.status === 403) {
    throw new ErrorApi('Tu usuario no tiene permiso para hacer esto (solo administrador).', 403);
  }

  if (respuesta.status === 429) {
    throw new ErrorApi('Demasiados intentos. Espera un minuto y vuelve a intentar.', 429);
  }

  if (!respuesta.ok) {
    let detalle = `El servidor respondio ${respuesta.status}.`;
    try {
      // ProblemDetails de ASP.NET: { title, detail, errors? }
      const problema = (await respuesta.json()) as {
        title?: string;
        detail?: string;
        errors?: Record<string, string[]>;
      };
      const primeraValidacion = problema.errors ? Object.values(problema.errors)[0]?.[0] : undefined;
      detalle = problema.detail ?? primeraValidacion ?? problema.title ?? detalle;
    } catch {
      // cuerpo vacio o no JSON: se queda el mensaje generico
    }
    throw new ErrorApi(detalle, respuesta.status);
  }

  if (respuesta.status === 204) {
    return undefined as T;
  }

  return (await respuesta.json()) as T;
}

const post = <T>(ruta: string, cuerpo?: unknown) =>
  pedir<T>(ruta, { method: 'POST', body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });

const borrar = <T>(ruta: string) => pedir<T>(ruta, { method: 'DELETE' });

export const apiCruce = {
  iniciarSesion: (usuario: string, contrasena: string) =>
    post<SesionDto>('/auth/login', { usuario, contrasena }),

  yo: () => pedir<UsuarioDto>('/auth/yo'),

  cambiarContrasena: (actual: string, nueva: string) => post<void>('/auth/contrasena', { actual, nueva }),

  usuarios: () => pedir<UsuarioDto[]>('/usuarios'),

  crearUsuario: (datos: CrearUsuarioDto) => post<UsuarioDto>('/usuarios', datos),

  eliminarUsuario: (id: number) => borrar<void>(`/usuarios/${id}`),

  estadisticas: (dias = 7) => pedir<ResumenEstadisticasDto>(`/estadisticas/resumen?dias=${dias}`),

  obtenerEstado: () => pedir<EstadoCruceDto>('/semaforo/estado'),

  // ---- Usuario normal (sin cuenta): no necesitan token ----
  crucePublico: () => pedir<EstadoPublicoDto>('/publico/cruce'),

  traficoPublico: () => pedir<TraficoPublicoDto>('/publico/trafico'),

  cambiarModo: (modo: ModoOperacion) => post<EstadoCruceDto>('/semaforo/modo', { modo }),

  aplicarSecuencia: (accesos: ColorAccesoDto[]) =>
    post<EstadoCruceDto>('/semaforo/secuencia', { accesos }),

  detenerTodo: () => post<EstadoCruceDto>('/semaforo/detener'),

  solicitarEmergencia: (solicitud: SolicitudEmergenciaDto) =>
    post<EmergenciaDto>('/emergencias', solicitud),

  finalizarEmergencia: () => post<void>('/emergencias/fin'),

  emergenciasRecientes: (cantidad = 5) =>
    pedir<EmergenciaDto[]>(`/emergencias/recientes?cantidad=${cantidad}`),
};

export function mensajeDeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Ocurrio un error inesperado.';
}
