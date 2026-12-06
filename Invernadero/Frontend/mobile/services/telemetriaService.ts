import type { Riego, EstadoDispositivo } from '../types';
import { BackendApiError, backendApiEnabled, descargarCsvApi, solicitarApi } from './backendApi';
import { MENSAJE_SIN_RED, estaSinRed } from './offline/conexion';
import {
  construirEstadoDispositivo,
  EstadoRaspberry,
  LecturaApi,
  LecturasActualesApi,
  mapearLecturasActuales,
  mapearRiegoApi,
  RiegoApi,
} from './telemetriaMapping';

const INVERNADERO_ID = Number.parseInt(process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1', 10);

/** Última lectura de cada sensor del invernadero (una fila por tipo, no el historial). */
export async function obtenerLecturasBackend(): Promise<LecturasActualesApi> {
  const lecturas = await solicitarApi<LecturaApi[]>(
    `/api/Lecturas/actuales?invernaderoId=${INVERNADERO_ID}`,
  );
  return mapearLecturasActuales(lecturas);
}

export async function obtenerRiegosBackend(): Promise<Riego[]> {
  const riegos = await solicitarApi<RiegoApi[]>(`/api/Riegos?limite=1000&invernaderoId=${INVERNADERO_ID}`);
  return riegos.map(mapearRiegoApi);
}

export async function comprobarBackend(): Promise<boolean> {
  await solicitarApi<LecturaApi[]>('/api/Lecturas?limite=1');
  return true;
}

export async function exportarLecturasBackend(): Promise<string> {
  return descargarCsvApi('/api/Lecturas/exportar.csv');
}

/** Respuesta de POST /api/Comandos (lo que contestó la Raspberry). */
interface RespuestaComando {
  accion: string;
  status: number;
  respuesta?: { ok?: boolean; mensaje?: string } | null;
}

/**
 * Manda un comando a la Raspberry: app -> API -> IoT Hub (método directo) -> Raspberry.
 * Si la Raspberry no está conectada, la API responde 503 y aquí se lanza el error con el mensaje.
 * Sin red del teléfono no se manda ni se encola: la Raspberry sigue en automático.
 */
async function comandoRaspberry(
  accion:
    | 'regar'
    | 'detener_riego'
    | 'ventilador'
    | 'lampara'
    | 'modo_auto'
    | 'paro_emergencia'
    | 'estado'
    | 'umbral'
    | 'ventilador_umbral'
    | 'lampara_umbral'
    | 'tomar_foto',
  extra: Record<string, unknown> = {},
): Promise<RespuestaComando> {
  if (estaSinRed()) throw new Error(MENSAJE_SIN_RED);
  const resultado = await solicitarApi<RespuestaComando>('/api/Comandos', {
    method: 'POST',
    body: JSON.stringify({ accion, ...extra }),
  });
  if (resultado.status >= 300 || resultado.respuesta?.ok === false) {
    throw new Error(resultado.respuesta?.mensaje ?? `La Raspberry rechazó el comando (${resultado.status}).`);
  }
  return resultado;
}

function exigirApi(): void {
  if (!backendApiEnabled) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para ver los datos reales.');
  }
}

/**
 * Estado real del dispositivo: se le pregunta a la Raspberry con el comando "estado"
 * (app -> API -> IoT Hub) y, aparte, está "en línea" si su última lectura tiene < 2 min.
 * Si la Raspberry no contesta, bomba, ventilador, lámpara y modo automático quedan en null (desconocido).
 */
export async function estadoDispositivo(): Promise<EstadoDispositivo> {
  exigirApi();
  const [ultima, comando] = await Promise.allSettled([
    solicitarApi<LecturaApi[]>(`/api/Lecturas?limite=1&invernaderoId=${INVERNADERO_ID}`),
    comandoRaspberry('estado'),
  ]);

  const fechaLectura = ultima.status === 'fulfilled' ? ultima.value[0]?.fechaHora : undefined;
  const rpi: EstadoRaspberry | null =
    comando.status === 'fulfilled' ? ((comando.value.respuesta as EstadoRaspberry | null) ?? null) : null;

  return construirEstadoDispositivo(rpi, fechaLectura, Date.now());
}

/** Último riego registrado (null si no hay). */
export async function ultimoRiego(_plantaId?: string): Promise<Riego | null> {
  exigirApi();
  const riegos = await solicitarApi<RiegoApi[]>(`/api/Riegos?limite=1&invernaderoId=${INVERNADERO_ID}`);
  return riegos[0] ? mapearRiegoApi(riegos[0]) : null;
}

/*
 * Los comandos devuelven el mensaje de la Raspberry, no el estado: la Raspberry aplica el cambio en su siguiente
 * vuelta, así que un "estado" pedido en seguida todavía sería el viejo (y gastaría cuota de IoT Hub). La app vuelve
 * a pedir el estado a los 2 y 5 s (useRefrescarEstado).
 */
export async function alternarBomba(activa: boolean): Promise<string> {
  exigirApi();
  return mensaje(await comandoRaspberry(activa ? 'regar' : 'detener_riego'), activa ? 'Riego iniciado' : 'Riego detenido');
}

/** true enciende, false apaga, null regresa el ventilador a automático (por temperatura). */
export async function alternarVentilador(activa: boolean | null): Promise<string> {
  exigirApi();
  return mensaje(await comandoRaspberry('ventilador', { encender: activa }), 'Ventilador actualizado');
}

/** true enciende, false apaga, null regresa la lámpara a automático (por luz; apagada si no hay sensor). */
export async function alternarLampara(activa: boolean | null): Promise<string> {
  exigirApi();
  return mensaje(await comandoRaspberry('lampara', { encender: activa }), 'Lámpara actualizada');
}

export async function establecerModoAuto(modo: boolean): Promise<string> {
  exigirApi();
  return mensaje(await comandoRaspberry('modo_auto', { activo: modo }), modo ? 'Riego automático activado' : 'Riego automático pausado');
}

export async function paradaEmergencia(): Promise<string> {
  exigirApi();
  return mensaje(await comandoRaspberry('paro_emergencia'), 'Paro de emergencia');
}

function mensaje(resultado: RespuestaComando, porDefecto: string): string {
  return resultado.respuesta?.mensaje ?? porDefecto;
}

/** Riegos manuales de hoy (día de México): máximo, hechos y cuántos quedan (GET /api/Comandos/riegos-manuales-hoy). */
export interface RiegosManualesHoy {
  maximo: number;
  hechos: number;
  quedan: number;
}

export async function riegosManualesHoy(): Promise<RiegosManualesHoy> {
  exigirApi();
  return solicitarApi<RiegosManualesHoy>('/api/Comandos/riegos-manuales-hoy');
}

/**
 * Riego adaptativo: cambia en la Raspberry la humedad mínima para empezar a regar
 * (normalmente el umbral que sugiere el modelo). La Raspberry lo guarda y sobrevive a reinicios.
 */
export async function aplicarUmbral(humedadMinima: number): Promise<string> {
  exigirApi();
  const resultado = await comandoRaspberry('umbral', { humedadMinima: Math.round(humedadMinima) });
  return resultado.respuesta?.mensaje ?? `Umbral aplicado: ${Math.round(humedadMinima)} %`;
}

/** Riego sugerido para la especie que detectó la cámara (GET /api/Comandos/riego-sugerido; null = sin sugerencia). */
export interface RiegoSugerido {
  especie: string;
  humedadIdealBaja: number;
  humedadIdealAlta: number;
  humedadMinima: number;
  humedadObjetivo: number;
}

export async function riegoSugerido(): Promise<RiegoSugerido | null> {
  exigirApi();
  return (await solicitarApi<RiegoSugerido | undefined>('/api/Comandos/riego-sugerido')) ?? null;
}

/**
 * Aplica el riego de la especie: humedad mínima y objetivo. Operador y admin (el operador solo puede mandar
 * exactamente el sugerido; la API lo revisa). Devuelve el mensaje de la Raspberry.
 */
export async function aplicarRiegoEspecie(humedadMinima: number, humedadObjetivo: number): Promise<string> {
  exigirApi();
  const resultado = await comandoRaspberry('umbral', { humedadMinima, humedadObjetivo });
  return resultado.respuesta?.mensaje ?? `Riego ajustado: ${humedadMinima} % → ${humedadObjetivo} %`;
}

/**
 * La Raspberry toma una foto al momento con la webcam y la sube (operador y admin; máximo 1 por minuto).
 * La foto tarda unos segundos en llegar a la API. Devuelve el mensaje de la Raspberry.
 */
export async function tomarFoto(): Promise<string> {
  exigirApi();
  const resultado = await comandoRaspberry('tomar_foto');
  return resultado.respuesta?.mensaje ?? 'Foto tomada; aparecerá en unos segundos.';
}

/** Medición manual de la planta (POST/GET /api/Mediciones). */
/** Temperaturas del ventilador en automático (solo admin). Devuelve el mensaje de la Raspberry. */
export async function aplicarAjusteVentilador(encenderC: number, apagarC: number): Promise<string> {
  exigirApi();
  const r = await comandoRaspberry('ventilador_umbral', { encenderC, apagarC });
  return r.respuesta?.mensaje ?? 'Ventilador actualizado';
}

/** Luz (lux) con la que la lámpara enciende y apaga en automático (solo admin). */
export async function aplicarAjusteLampara(encenderLux: number, apagarLux: number): Promise<string> {
  exigirApi();
  const r = await comandoRaspberry('lampara_umbral', { encenderLux, apagarLux });
  return r.respuesta?.mensaje ?? 'Lámpara actualizada';
}

export interface Medicion {
  id: number;
  fecha: string; // yyyy-MM-dd
  alturaCm: number;
  hojas: number;
  observaciones?: string | null;
}

export async function listarMediciones(): Promise<Medicion[]> {
  exigirApi();
  return solicitarApi<Medicion[]>(`/api/Mediciones?invernaderoId=${INVERNADERO_ID}&limite=60`);
}

export interface DatosMedicion {
  fecha: string;
  alturaCm: number;
  hojas: number;
  observaciones?: string;
}

/** llave: Idempotency-Key de la cola sin conexión (la API no la guarda dos veces). */
export async function registrarMedicion(datos: DatosMedicion, llave?: string): Promise<Medicion> {
  exigirApi();
  return solicitarApi<Medicion>('/api/Mediciones', {
    method: 'POST',
    body: JSON.stringify({ invernaderoId: INVERNADERO_ID, ...datos }),
    headers: llave ? { 'Idempotency-Key': llave } : undefined,
  });
}

/** Un día del historial: promedios de los sensores y agua de los riegos de ese día. */
export interface DiaHistorial {
  dia: string; // yyyy-MM-dd, hora local
  humedad: number | null;
  temperatura: number | null;
  luz: number | null;
  aguaMl: number;
  riegos: number;
}

interface ResumenDiarioApi {
  dia: string;
  tipo: string;
  promedio: number;
  minimo: number;
  maximo: number;
  cantidad: number;
}

/** Fecha local (yyyy-MM-dd) de un instante. */
function diaLocal(fecha: Date): string {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Historial por día (GET /api/Lecturas/diario) más el agua de los riegos (GET /api/Riegos).
 * Devuelve un elemento por día aunque no haya datos (valores null), del más viejo al más nuevo.
 */
export async function historialDiario(dias = 14): Promise<DiaHistorial[]> {
  exigirApi();
  const offset = -new Date().getTimezoneOffset();
  const inicio = new Date();
  inicio.setHours(0, 0, 0, 0);
  inicio.setDate(inicio.getDate() - (dias - 1));

  const [resumen, riegos] = await Promise.all([
    solicitarApi<ResumenDiarioApi[]>(
      `/api/Lecturas/diario?dias=${dias}&invernaderoId=${INVERNADERO_ID}&utcOffsetMin=${offset}`,
    ),
    solicitarApi<RiegoApi[]>(
      `/api/Riegos?limite=1000&invernaderoId=${INVERNADERO_ID}&desde=${encodeURIComponent(inicio.toISOString())}`,
    ),
  ]);

  const porDia = new Map<string, DiaHistorial>();
  for (let i = 0; i < dias; i++) {
    const fecha = new Date(inicio);
    fecha.setDate(inicio.getDate() + i);
    const dia = diaLocal(fecha);
    porDia.set(dia, { dia, humedad: null, temperatura: null, luz: null, aguaMl: 0, riegos: 0 });
  }
  for (const fila of resumen) {
    const dia = porDia.get(fila.dia);
    if (!dia) continue;
    const valor = Number(fila.promedio.toFixed(1));
    if (fila.tipo === 'humedad_suelo') dia.humedad = valor;
    else if (fila.tipo === 'temperatura') dia.temperatura = valor;
    else if (fila.tipo === 'luz') dia.luz = Math.round(fila.promedio);
  }
  for (const riego of riegos) {
    const dia = porDia.get(diaLocal(new Date(riego.fechaHoraInicio)));
    if (!dia) continue;
    dia.aguaMl += riego.volumenMl ?? 0;
    dia.riegos += 1;
  }
  return [...porDia.values()];
}

/** Respuesta de POST /api/Predicciones (ver Invernadero/ML/score.py). */
export interface PrediccionApi {
  modeloVersion?: string | null;
  horasHastaProximoRiego: number;
  momentoProximoRiego?: string | null;
  aguaEstimada24hMl: number;
  horizonteDias: number;
  crecimientoEstimadoCm: number;
  alturaEstimadaCm: number;
  hojasNuevasEstimadas: number;
  umbralSugeridoPct?: number | null;
  horasDeDatos: number;
  riegosUsados: number;
  fuente?: 'real' | 'demostracion';
  diasReales?: number;
  /** Qué corrió el modelo: el endpoint de Azure ML o el mismo modelo en ONNX dentro de la API. */
  motor?: 'endpoint' | 'local';
}

export type ResultadoPrediccion =
  | { estado: 'ok'; prediccion: PrediccionApi }
  | { estado: 'faltan_datos'; mensaje: string }
  | { estado: 'no_disponible'; mensaje: string };

/**
 * Pide la predicción al modelo de Azure ML (POST /api/Predicciones).
 * 400/422 = todavía no hay datos suficientes; 503 = el modelo no está configurado o no responde.
 */
export async function prediccion(): Promise<ResultadoPrediccion> {
  exigirApi();
  try {
    const datos = await solicitarApi<PrediccionApi>('/api/Predicciones', {
      method: 'POST',
      body: JSON.stringify({ invernaderoId: INVERNADERO_ID, mediciones: [] }),
    });
    return { estado: 'ok', prediccion: datos };
  } catch (error) {
    if (error instanceof BackendApiError && (error.status === 400 || error.status === 422)) {
      return {
        estado: 'faltan_datos',
        mensaje: 'Faltan datos (se necesitan ~8 días de lecturas y 2 mediciones de la planta).',
      };
    }
    if (error instanceof BackendApiError && error.status === 503) {
      return { estado: 'no_disponible', mensaje: error.message };
    }
    throw error;
  }
}

/** Límites del riego manual (iguales a la API y a Embebidos/config.py). */
export const RIEGO_MANUAL_ML_MIN = 20;
export const RIEGO_MANUAL_ML_MAX = 600;
/** Lo que manda el botón "Regar 180 mL" de Cámara (dentro de MIN/MAX). */
export const RIEGO_MANUAL_ML_DEFECTO = 180;

/**
 * Riego manual desde la app (SCRUM-58/59): manda "regar" con los mL a la Raspberry por la API.
 * La Raspberry apaga la bomba cuando el caudalímetro cuenta esos mL (o al tiempo máximo) y el
 * riego real llega después por la telemetría (IoT Hub -> Function -> API) con el agua medida.
 */
export async function regarAhora(
  plantaId: string,
  volumenMl: number,
  nombreOperador: string,
): Promise<Riego> {
  if (!backendApiEnabled) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para regar desde la app.');
  }
  if (
    !Number.isInteger(volumenMl) ||
    volumenMl < RIEGO_MANUAL_ML_MIN ||
    volumenMl > RIEGO_MANUAL_ML_MAX
  ) {
    throw new Error(`El riego manual debe ser de ${RIEGO_MANUAL_ML_MIN} a ${RIEGO_MANUAL_ML_MAX} mL.`);
  }
  await comandoRaspberry('regar', { volumenMl });
  return {
    id: `comando-${Date.now()}`,
    plantaId,
    inicio: new Date().toISOString(),
    duracionSeg: 0,
    volumenMl,
    origen: 'manual',
    operadorNombre: nombreOperador,
  };
}
