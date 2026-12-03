import { PLANTAS_SEMILLA } from '@/mocks/datos';
import type { AjustesRaspberry, EstadoDispositivo, EventoTimeline, OrigenRiego, Riego } from '../types';
import { textoConUnidad } from '../utils/valoresSensor';

export interface LecturaApi {
  id: number;
  sensorId: string;
  tipo: string;
  valor: number;
  unidad: string;
  invernaderoId: number | null;
  fechaHora: string;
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
}

const INVERNADERO_ID = Number.parseInt(process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1', 10);

function masReciente(lectura: LecturaApi, anterior?: LecturaApi): boolean {
  return !anterior || Date.parse(lectura.fechaHora) > Date.parse(anterior.fechaHora);
}

export function mapearLecturasActuales(lecturas: LecturaApi[]): LecturasActualesApi {
  const ultimas = new Map<string, LecturaApi>();
  for (const lectura of lecturas) {
    const tipo = lectura.tipo.trim().toLowerCase();
    const anterior = ultimas.get(tipo);
    if (masReciente(lectura, anterior)) ultimas.set(tipo, lectura);
  }

  const resultado: LecturasActualesApi = {};
  const mapearNumero = (tipo: string, asignar: (valor: number) => void) => {
    const lectura = ultimas.get(tipo);
    if (lectura) asignar(lectura.valor);
  };

  mapearNumero('humedad_suelo', (valor) => { resultado.humedadSuelo = valor; });
  mapearNumero('temperatura', (valor) => { resultado.temperatura = valor; });
  mapearNumero('humedad_aire', (valor) => { resultado.humedadAmbiente = valor; });
  mapearNumero('luz', (valor) => { resultado.luz = valor; });
  mapearNumero('nivel_deposito', (valor) => { resultado.nivelDeposito = valor; });
  mapearNumero('caudal', (valor) => { resultado.caudalLmin = valor; });

  const flotador = ultimas.get('flotador_vacio');
  if (flotador) resultado.flotadorVacio = flotador.valor !== 0;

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
  ajustes?: AjustesRaspberry;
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
    ajustes: rpi?.ajustes,
  };
}

export function mapearRiegoApi(riego: RiegoApi): Riego {
  const planta = PLANTAS_SEMILLA.find(
    (item) =>
      item.id === riego.zona ||
      item.nombre === riego.zona ||
      item.sector === riego.zona,
  );

  return {
    id: String(riego.id),
    plantaId: planta?.id ?? String(riego.invernaderoId ?? INVERNADERO_ID),
    inicio: riego.fechaHoraInicio,
    duracionSeg: riego.duracionSegundos,
    volumenMl: riego.volumenMl ?? undefined,
    origen: riego.origen,
    humedadAntes: riego.humedadDetectada ?? undefined,
  };
}

export function mapearRiegoTimeline(riego: Riego): EventoTimeline {
  const planta = PLANTAS_SEMILLA.find((item) => item.id === riego.plantaId);

  return {
    id: riego.id,
    tipo: 'riego',
    titulo: `Riego ${riego.origen}`,
    descripcion:
      riego.volumenMl === undefined
        ? `Riego registrado en ${planta?.nombre ?? riego.plantaId} (sin medición de agua).`
        : `Riego registrado de ${textoConUnidad(riego.volumenMl, ' mL', 0)} en ${planta?.nombre ?? riego.plantaId}.`,
    fecha: riego.inicio,
    plantaId: riego.plantaId,
    plantaNombre: planta?.nombre ?? riego.plantaId,
    humedadAntes: riego.humedadAntes,
    volumenMl: riego.volumenMl,
    origen: riego.origen,
  };
}
