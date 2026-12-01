import { File } from 'expo-file-system';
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

/** Tipo MIME según la extensión del archivo grabado. */
function tipoAudio(nombre: string): string {
  const extension = nombre.split('.').pop()?.toLowerCase();
  if (extension === 'aac') return 'audio/aac';
  if (extension === 'wav') return 'audio/wav';
  if (extension === 'webm') return 'audio/webm';
  return 'audio/mp4';
}

export const envioBackend: ServicioEnvio = {
  esSimulado: false,

  async enviar(grabacion) {
    if (!grabacion.uri) {
      throw new Error('No se encontró el archivo de audio de la grabación.');
    }

    const audio = new File(grabacion.uri);

    if (!audio.exists || audio.size === 0) {
      throw new Error('El archivo de audio ya no está disponible. Vuelve a grabar.');
    }

    const nombre = audio.name || 'grabacion.aac';
    const formulario = new FormData();
    // Forma { uri, name, type } de React Native: el tipo correcto evita que la API lo rechace
    formulario.append('audio', { uri: grabacion.uri, name: nombre, type: tipoAudio(nombre) } as unknown as Blob);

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
