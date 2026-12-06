/**
 * Reconocimiento de voz: el texto lo genera Azure Speech en el servidor (fast transcription,
 * es-MX o en-US) cuando se envía la grabación (POST /api/speech/receive). Mientras se graba no hay
 * texto en vivo; la transcripción llega junto con el resultado de la orden.
 */

export interface EventosReconocimiento {
  /** Se invoca con el texto parcial acumulado conforme llega el reconocimiento. */
  onParcial: (texto: string) => void;
}

export interface SesionReconocimiento {
  /** Finaliza el reconocimiento y devuelve el texto final. */
  detener: () => string;
  /** Aborta el reconocimiento y descarta cualquier texto. */
  cancelar: () => void;
}

export interface ServicioReconocimiento {
  /** true si el texto fuera de prueba (ya no hay implementación simulada). */
  readonly esSimulado: boolean;
  /** true si hay texto en vivo mientras se graba. */
  readonly enVivo: boolean;
  iniciar: (eventos: EventosReconocimiento) => SesionReconocimiento;
}

/** El audio se transcribe en el servidor al enviarlo: aquí no se genera texto. */
export const reconocimientoEnServidor: ServicioReconocimiento = {
  esSimulado: false,
  enVivo: false,
  iniciar: () => ({
    detener: () => '',
    cancelar: () => undefined,
  }),
};

export const servicioReconocimiento: ServicioReconocimiento = reconocimientoEnServidor;
