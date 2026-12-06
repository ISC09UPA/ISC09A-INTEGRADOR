import { archivoParaSubir } from '../../services/archivoLocal';
import { BackendApiError, solicitarApi } from '../../services/backendApi';
import { MENSAJE_SIN_RED, estaSinRed } from '../../services/offline/conexion';

export interface GrabacionParaEnviar {
  /** URI local del archivo de audio (AAC en Android, WAV en iOS). */
  uri: string | null;
  duracionMs: number;
  transcripcion: string;
}

/** Lo que devuelve la API: texto reconocido por Azure Speech y resultado de la orden. */
export interface ResultadoVoz {
  /** Texto que reconoció Azure Speech. */
  texto: string;
  /** Comando que se mandó a la Raspberry (null si no se reconoció una orden). */
  accion: string | null;
  entendido: boolean;
  ejecutado: boolean;
  mensaje: string;
}

export interface ServicioEnvio {
  readonly esSimulado: boolean;
  /** Rechaza la promesa si el envío falla. */
  enviar: (grabacion: GrabacionParaEnviar) => Promise<ResultadoVoz>;
}

interface RespuestaSpeech extends ResultadoVoz {
  status: string;
}

export const envioBackend: ServicioEnvio = {
  esSimulado: false,

  async enviar(grabacion) {
    if (!grabacion.uri) {
      throw new Error('No se encontró el archivo de audio de la grabación.');
    }
    // La voz manda órdenes a la Raspberry: sin red no se encola
    if (estaSinRed()) throw new Error(MENSAJE_SIN_RED);

    // .aac en Android (audio/aac) y .wav en iOS (audio/wav): name y type salen del File
    const audio = archivoParaSubir(grabacion.uri, 'El archivo de audio ya no está disponible. Vuelve a grabar.');
    const formulario = new FormData();
    formulario.append('audio', audio);

    let respuesta: RespuestaSpeech;
    try {
      respuesta = await solicitarApi<RespuestaSpeech>('/api/speech/receive', {
        method: 'POST',
        body: formulario,
      });
    } catch (e) {
      const rechazo = resultadoDeRechazo(e);
      if (rechazo) return rechazo;
      throw e;
    }

    if (respuesta.status !== 'procesado') {
      throw new Error('La API devolvió un estado inesperado para la solicitud de voz.');
    }
    return respuesta;
  },
};

/**
 * La API entendió la orden pero no la mandó a la Raspberry: sin permiso (403), paro de emergencia (409)
 * o límite de riegos manuales o de fotos (429). Se muestra como resultado con el motivo, no como error de envío.
 */
export function resultadoDeRechazo(e: unknown): ResultadoVoz | null {
  if (!(e instanceof BackendApiError) || !e.datos) return null;
  const codigo = e.datos.codigo;
  if (!['sin_permiso', 'paro_emergencia', 'limite_riegos', 'limite_riegos_dia', 'limite_fotos'].includes(String(codigo))) return null;
  return {
    texto: typeof e.datos.texto === 'string' ? e.datos.texto : '',
    accion: typeof e.datos.accion === 'string' ? e.datos.accion : null,
    entendido: true,
    ejecutado: false,
    mensaje: e.message,
  };
}

export const servicioEnvio: ServicioEnvio = envioBackend;
