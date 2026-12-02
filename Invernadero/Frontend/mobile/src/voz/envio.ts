import { archivoParaSubir } from '../../services/archivoLocal';
import { solicitarApi } from '../../services/backendApi';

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

    // .aac en Android (audio/aac) y .wav en iOS (audio/wav): name y type salen del File
    const audio = archivoParaSubir(grabacion.uri, 'El archivo de audio ya no está disponible. Vuelve a grabar.');
    const formulario = new FormData();
    formulario.append('audio', audio);

    const respuesta = await solicitarApi<RespuestaSpeech>('/api/speech/receive', {
      method: 'POST',
      body: formulario,
    });

    if (respuesta.status !== 'procesado') {
      throw new Error('La API devolvió un estado inesperado para la solicitud de voz.');
    }
    return respuesta;
  },
};

export const servicioEnvio: ServicioEnvio = envioBackend;
