import type { EstadoDispositivo, EventoTimeline, OrigenRiego, Riego } from '../types';

export interface LecturaApi {
  id: number;
  sensorId: string;
  tipo: string;
  valor: number;
  unidad: string;
  invernaderoId: number | null;
  fechaHora: string;
  /** Solo en /api/Lecturas/actuales: segundos desde la lectura y si todavía cuenta como actual. */
  antiguedadSegundos?: number;
  vigente?: boolean;
  minutosVigencia?: number;
}

export interface RiegoApi {
  id: number;
  invernaderoId: number | null;
  zona: string | null;
  fechaHoraInicio: string;
  duracionSegundos: number;
  volumenMl: number | null;
  origen: OrigenRiego;
  humedadDetectada: number | null;
  umbral: number | null;
}

export interface LecturasActualesApi {
  humedadSuelo?: number;
  temperatura?: number;
  humedadAmbiente?: number;
  luz?: number;
  nivelDeposito?: number;
  caudalLmin?: number;
  flotadorVacio?: boolean;
  timestamp?: string;
  /**
   * Fecha de la última lectura de los sensores cuyo dato ya no es actual (más de 5 min, o lo que diga la API):
   * su valor se deja vacío ("—") y la app muestra "última hace X".
   */
  viejas?: Partial<Record<CampoLectura, string>>;
}

export type CampoLectura = 'humedadSuelo' | 'temperatura' | 'humedadAmbiente' | 'luz' | 'nivelDeposito' | 'caudalLmin';

/** Si la API no dice si es vigente (versión vieja), se usa este límite. */
export const MINUTOS_VIGENCIA_PREDETERMINADOS = 5;

function esVigente(lectura: LecturaApi, ahoraMs: number): boolean {
  if (typeof lectura.vigente === 'boolean') return lectura.vigente;
  const ms = Date.parse(lectura.fechaHora);
  return Number.isFinite(ms) && ahoraMs - ms <= MINUTOS_VIGENCIA_PREDETERMINADOS * 60_000;
}

const INVERNADERO_ID = Number.parseInt(process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1', 10);

function masReciente(lectura: LecturaApi, anterior?: LecturaApi): boolean {
  return !anterior || Date.parse(lectura.fechaHora) > Date.parse(anterior.fechaHora);
}

export function mapearLecturasActuales(lecturas: LecturaApi[], ahoraMs: number = Date.now()): LecturasActualesApi {
  const ultimas = new Map<string, LecturaApi>();
  for (const lectura of lecturas) {
    const tipo = lectura.tipo.trim().toLowerCase();
    const anterior = ultimas.get(tipo);
    if (masReciente(lectura, anterior)) ultimas.set(tipo, lectura);
  }

  const resultado: LecturasActualesApi = {};
  const viejas: Partial<Record<CampoLectura, string>> = {};
  const mapearNumero = (tipo: string, campo: CampoLectura) => {
    const lectura = ultimas.get(tipo);
    if (!lectura) return;
    // Una lectura vieja nunca se muestra como actual: queda "—" con "última hace X"
    if (esVigente(lectura, ahoraMs)) resultado[campo] = lectura.valor;
    else viejas[campo] = lectura.fechaHora;
  };

  mapearNumero('humedad_suelo', 'humedadSuelo');
  mapearNumero('temperatura', 'temperatura');
  mapearNumero('humedad_aire', 'humedadAmbiente');
  mapearNumero('luz', 'luz');
  mapearNumero('nivel_deposito', 'nivelDeposito');
  mapearNumero('caudal', 'caudalLmin');
  if (Object.keys(viejas).length > 0) resultado.viejas = viejas;

  const flotador = ultimas.get('flotador_vacio');
  if (flotador && esVigente(flotador, ahoraMs)) resultado.flotadorVacio = flotador.valor !== 0;

  const fechas = [...ultimas.values()].map((lectura) => lectura.fechaHora);
  const fechaMasReciente = fechas.sort(
    (a, b) => Date.parse(b) - Date.parse(a),
  )[0];
  if (fechaMasReciente) resultado.timestamp = fechaMasReciente;

  return resultado;
}

/** Lo que contesta la Raspberry al comando "estado" (ver Embebidos/main.py). */
export interface EstadoRaspberry {
  ok?: boolean;
  fechaHora?: string;
  bomba?: boolean;
  /** Sesión de riego en curso (también en la pausa entre pulsos, con la bomba apagada). */
  riegoEnCurso?: boolean;
  ventilador?: boolean;
  lampara?: boolean;
  /** "auto" = por luz (BH1750), "manual" = la app la prendió/apagó. */
  lamparaModo?: 'auto' | 'manual';
  riegoAutomatico?: boolean;
  /** true después de un paro de emergencia, hasta que un admin reanuda (modo_auto activo). */
  paroEmergencia?: boolean;
  sinAgua?: boolean;
  humedadMinima?: number;
  humedadObjetivo?: number;
  ventiladorEncenderC?: number;
  ventiladorApagarC?: number;
  lamparaEncenderLux?: number;
  lamparaApagarLux?: number;
}

/** Si la última lectura tiene menos de esto, la Raspberry se considera en línea. */
export const LIMITE_EN_LINEA_MS = 2 * 60 * 1000;

/**
 * Estado del dispositivo a partir de la respuesta al comando "estado" (null si no contestó)
 * y de la fecha de la última lectura. Lo que no se sabe queda en null: nunca se inventa
 * "bomba apagada" o "modo automático activo" si la Raspberry no lo dijo.
 */
export function construirEstadoDispositivo(
  rpi: EstadoRaspberry | null,
  fechaUltimaLectura: string | undefined,
  ahoraMs: number,
): EstadoDispositivo {
  const msLectura = fechaUltimaLectura === undefined ? Number.NaN : Date.parse(fechaUltimaLectura);
  const lecturaReciente = Number.isFinite(msLectura) && ahoraMs - msLectura < LIMITE_EN_LINEA_MS;
  const online = rpi !== null || lecturaReciente;
  const bomba = rpi?.bomba ?? null;
  const sinAgua = rpi?.sinAgua;

  return {
    online,
    ultimaSync: rpi?.fechaHora ?? fechaUltimaLectura ?? '',
    bomba,
    riegoEnCurso: rpi?.riegoEnCurso ?? null,
    ventilador: rpi?.ventilador ?? null,
    leds: rpi?.lampara ?? null,
    lamparaAuto: rpi?.lamparaModo === undefined ? null : rpi.lamparaModo === 'auto',
    valvulaLlenado: false, // la maqueta no tiene válvula de llenado
    ledIndicador: !online ? 'rojo' : bomba === true ? 'azul' : sinAgua === true ? 'amarillo' : 'verde',
    modoAuto: rpi?.riegoAutomatico ?? null,
    paroEmergencia: rpi?.paroEmergencia ?? null,
    respondeComandos: rpi !== null,
    sinAgua,
    humedadMinima: rpi?.humedadMinima,
    humedadObjetivo: rpi?.humedadObjetivo,
    ventiladorEncenderC: rpi?.ventiladorEncenderC,
    ventiladorApagarC: rpi?.ventiladorApagarC,
    lamparaEncenderLux: rpi?.lamparaEncenderLux,
    lamparaApagarLux: rpi?.lamparaApagarLux,
  };
}

export function mapearRiegoApi(riego: RiegoApi): Riego {
  return {
    id: String(riego.id),
    // La zona que mandó la Raspberry (o el invernadero si no mandó zona)
    plantaId: riego.zona?.trim() || `Invernadero ${riego.invernaderoId ?? INVERNADERO_ID}`,
    inicio: riego.fechaHoraInicio,
    duracionSeg: riego.duracionSegundos,
    volumenMl: riego.volumenMl ?? 0,
    origen: riego.origen,
    humedadAntes: riego.humedadDetectada ?? undefined,
  };
}

export function mapearRiegoTimeline(riego: Riego): EventoTimeline {
  const cuanto = riego.volumenMl > 0 ? `${riego.volumenMl} mL` : `${riego.duracionSeg} s`;
  return {
    id: riego.id,
    tipo: 'riego',
    titulo: `Riego ${riego.origen}`,
    descripcion: `Riego registrado de ${cuanto} en ${riego.plantaId}.`,
    fecha: riego.inicio,
    plantaId: riego.plantaId,
    plantaNombre: riego.plantaId,
    humedadAntes: riego.humedadAntes,
    volumenMl: riego.volumenMl,
    origen: riego.origen,
  };
}
