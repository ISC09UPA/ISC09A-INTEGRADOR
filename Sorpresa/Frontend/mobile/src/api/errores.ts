import { isAxiosError } from 'axios';
import { MENSAJE_TOKEN_FACIAL_VENCIDO } from './token';

function errorDelServidor(datos: unknown): string | null {
  if (typeof datos === 'string') return datos.trim() || null;
  if (typeof datos !== 'object' || datos === null) return null;
  const error = (datos as { error?: unknown }).error;
  return typeof error === 'string' && error.trim() ? error : null;
}

/** `predeterminado` sustituye al mensaje genérico cuando el error no trae uno más específico. */
export function mensajeError(e: unknown, predeterminado = 'Ocurrió un error inesperado'): string {
  if (!isAxiosError(e)) {
    return e instanceof Error && e.message ? e.message : predeterminado;
  }

  const servidor = errorDelServidor(e.response?.data);
  if (servidor) return servidor;

  const url = typeof e.config?.url === 'string' ? e.config.url : '';
  const estado = e.response?.status;

  if (estado === 400) return 'Revisa los datos enviados e intenta nuevamente.';

  if (estado === 401) {
    if (url.includes('/auth/login-rostro')) {
      return 'No se reconoció el rostro. Intenta con otra fotografía.';
    }
    if (url.includes('/auth/login')) return 'Correo o contraseña incorrectos.';
    if (url.includes('/auth/me')) return 'La sesión guardada ya no es válida.';
    if (url.includes('/abrir')) return MENSAJE_TOKEN_FACIAL_VENCIDO;
    return 'Tu sesión venció. Vuelve a iniciar sesión.';
  }

  if (estado === 403) {
    if (url.includes('/abrir')) {
      return 'Necesitas una validación facial vigente para abrir el locker.';
    }
    return 'No tienes permiso para realizar esta acción.';
  }

  if (estado === 404) {
    return url.includes('/comandos/')
      ? 'No se encontró el comando de apertura.'
      : 'No se encontró la renta solicitada.';
  }
  if (estado === 409) {
    if (url.includes('/abrir')) return 'El locker no puede abrirse en este momento.';
    return 'No hay lockers disponibles con capacidad suficiente.';
  }

  if (estado === 415) return 'El servidor no aceptó el formato de la solicitud.';
  if (e.code === 'ECONNABORTED') {
    return 'La conexión está muy lenta y la solicitud no terminó. Inténtalo de nuevo.';
  }
  if (!e.response) {
    return 'Sin conexión con el servidor. Revisa tu red; la app se reconectará sola.';
  }
  if (estado === 503) return 'El servicio no está disponible en este momento. Inténtalo en unos segundos.';
  if (estado === 504) return 'El servidor tardó demasiado en responder. Inténtalo de nuevo.';
  if (estado && estado >= 500) return 'El servidor no pudo procesar la solicitud.';

  return e.message || predeterminado;
}
