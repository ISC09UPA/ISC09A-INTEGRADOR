export type Rol = 'admin' | 'operador' | 'visitante';

export interface Usuario {
  id: string;
  nombre: string;
  email: string;
  rol: Rol;
  avatarUrl?: string;
}

export interface LecturaSensor {
  humedadSuelo: number;
  temperatura: number;
  humedadAmbiente: number;
  luz: number;
  nivelDeposito: number;
  caudalLmin: number;
  flotadorVacio: boolean;
  timestamp: string;
}

export type OrigenRiego = 'automatico' | 'manual' | 'ia';

export interface Riego {
  id: string;
  plantaId: string;
  inicio: string;
  duracionSeg: number;
  volumenMl: number;
  origen: OrigenRiego;
  humedadAntes?: number;
  humedadDespues?: number;
  operadorNombre?: string;
}

export interface EstadoDispositivo {
  online: boolean;
  ultimaSync: string;
  /** null = desconocido (la Raspberry no contestó el comando "estado"). */
  bomba: boolean | null;
  /** Hay un riego en curso (también entre pulsos, con la bomba apagada). null = desconocido. */
  riegoEnCurso?: boolean | null;
  ventilador: boolean | null;
  /** Lámpara (relé 3). null = desconocido. */
  leds: boolean | null;
  /** true = la lámpara va en automático por luz; null = desconocido. */
  lamparaAuto?: boolean | null;
  valvulaLlenado: boolean;
  ledIndicador: 'verde' | 'rojo' | 'azul' | 'amarillo';
  modoAuto: boolean | null;
  /** true = hay un paro de emergencia y solo un admin puede reanudar; null = desconocido. */
  paroEmergencia?: boolean | null;
  /** true si la Raspberry contestó el comando "estado" (si no, bomba/ventilador son desconocidos). */
  respondeComandos?: boolean;
  sinAgua?: boolean;
  /** Humedad mínima / objetivo con que riega ahora la Raspberry. */
  humedadMinima?: number;
  humedadObjetivo?: number;
  /** Ajustes del ventilador y la lámpara en automático (los guarda la Raspberry en ajustes.json). */
  ventiladorEncenderC?: number;
  ventiladorApagarC?: number;
  lamparaEncenderLux?: number;
  lamparaApagarLux?: number;
}

export type TendenciaCrecimiento = 'creciente' | 'estable' | 'decreciente';

export interface Prediccion {
  proximoRiegoEstimado: string;
  volumenSugeridoMl: number;
  tendencia: TendenciaCrecimiento;
  resumen: string;
}

export type TipoEventoTimeline = 'riego' | 'alerta' | 'clima' | 'ia';

export interface EventoTimeline {
  id: string;
  tipo: TipoEventoTimeline;
  titulo: string;
  descripcion: string;
  fecha: string;
  plantaId?: string;
  plantaNombre?: string;
  imagenUrl?: string;
  humedadAntes?: number;
  humedadDespues?: number;
  volumenMl?: number;
  nivelDepositoPct?: number;
  picoTemperaturaC?: number;
  certezaVigorPct?: number;
  origen?: OrigenRiego | 'sistema';
}

export type EstadoSaludEscaneo = 'vigorosa_sana' | 'observar' | 'plaga_detectada';

export interface EscaneoPlanta {
  id: string;
  fecha: string;
  especie: string;
  nombreCientifico: string;
  confianzaPct: number;
  salud: EstadoSaludEscaneo;
  descripcionSalud: string;
  /** Foto local recién tomada (al identificar). */
  imagenUrl?: string;
  /** Foto guardada en la API (GET /api/Diagnosticos/{id}/imagen, con la sesión): teléfono o cámara de la Raspberry. */
  fotoApi?: { uri: string; cacheKey: string };
  /** Quién tomó la foto: el teléfono o la cámara de la Raspberry. */
  origen?: 'app' | 'raspberry';
  /** Sin datos de la especie se omite (la pantalla oculta la sección). */
  condicionesOptimas?: {
    humedadSustrato: string;
    temperatura: string;
    fotoperiodo: string;
    riegoSugerido: string;
  };
  perfilAgronomico: string;
  ubicacionCompra?: string;
}

/** Vivero real cercano (Azure Maps, GET /api/Viveros). */
export interface Vivero {
  id: string;
  nombre: string;
  direccion?: string | null;
  telefono?: string | null;
  latitud: number;
  longitud: number;
  distanciaKm: number;
  categorias: string[];
}

export type TipoNotificacion =
  | 'deposito_vacio'
  | 'estres_hidrico'
  | 'temperatura_alta'
  | 'enfermedad_detectada'
  | 'riego_realizado'
  | 'dispositivo_desconectado';

export interface NotificacionApp {
  id: string;
  tipo: TipoNotificacion;
  titulo: string;
  cuerpo: string;
  fecha: string;
  leida: boolean;
}
