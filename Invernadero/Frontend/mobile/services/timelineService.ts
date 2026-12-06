import type { EventoTimeline, TipoEventoTimeline } from '../types';
import { riegosACsv } from '../utils/csv';
import { backendApiEnabled, solicitarApi } from './backendApi';
import { listarEscaneos } from './escaneosService';
import { mapearRiegoTimeline } from './telemetriaMapping';
import { obtenerRiegosBackend } from './telemetriaService';

// Timeline con datos reales de la API: riegos, alertas y diagnósticos (Azure IA). Sin datos de ejemplo.

const TAMANO_PAGINA = 10;
const INVERNADERO_ID = process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1';

/**
 * Dónde sigue la siguiente página: el último evento ya cargado (fecha + id). Se pagina por cursor y no por número
 * de página: si llega un riego o una alerta nueva entre una página y otra, la lista se recorre, y con slice por
 * número el último evento de una página se repetía al inicio de la siguiente ("two children with the same key").
 */
export interface CursorTimeline {
  fecha: string;
  id: string;
}

export interface FiltrosTimeline {
  tipo?: TipoEventoTimeline | 'todo';
  /** null/omitido = la primera página (lo más reciente). */
  antesDe?: CursorTimeline | null;
}

interface AlertaApi {
  id: number;
  tipo: string;
  nivel: string;
  titulo: string;
  mensaje: string;
  fechaHora: string;
  valor?: number | null;
}

function exigirApi(): void {
  if (!backendApiEnabled) throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para ver el timeline.');
}

/** Alerta de la API → evento (los "riego realizado" ya salen como riegos, no se repiten). */
export function mapearAlertaTimeline(a: AlertaApi): EventoTimeline | null {
  if (a.tipo === 'riego_realizado') return null;
  return {
    id: `alerta-${a.id}`,
    tipo: 'alerta',
    titulo: a.titulo,
    descripcion: a.mensaje,
    fecha: a.fechaHora,
    origen: 'sistema',
  };
}

async function todosLosEventos(): Promise<EventoTimeline[]> {
  const [riegos, alertas, diagnosticos] = await Promise.all([
    obtenerRiegosBackend(),
    solicitarApi<AlertaApi[]>(`/api/Alertas?invernaderoId=${INVERNADERO_ID}&limite=100`),
    listarEscaneos().catch(() => []), // si Custom Vision o la tabla fallan, el timeline sigue con lo demás
  ]);
  const eventos: EventoTimeline[] = [
    ...riegos.map(mapearRiegoTimeline),
    ...alertas.map(mapearAlertaTimeline).filter((e): e is EventoTimeline => e !== null),
    ...diagnosticos.map<EventoTimeline>((d) => ({
      id: d.id,
      tipo: 'ia',
      titulo: `Diagnóstico: ${d.especie}`,
      descripcion: d.descripcionSalud,
      fecha: d.fecha,
      certezaVigorPct: d.confianzaPct || undefined,
      origen: 'sistema',
    })),
  ];
  return eventos.sort(compararEventos);
}

function msFecha(fecha: string): number {
  const ms = Date.parse(fecha);
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

/**
 * Orden total del timeline: más reciente primero y, con la misma fecha, por id. Sin empates, el cursor siempre
 * sabe qué va antes y qué después.
 */
export function compararEventos(a: { fecha: string; id: string }, b: { fecha: string; id: string }): number {
  const porFecha = msFecha(b.fecha) - msFecha(a.fecha);
  if (porFecha !== 0 && !Number.isNaN(porFecha)) return porFecha;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** true si el evento va después del cursor (más viejo, o misma fecha con id menor). */
function vaDespues(e: EventoTimeline, cursor: CursorTimeline): boolean {
  return compararEventos(e, cursor) > 0;
}

/** Quita repetidos por id y se queda con el primero (por si dos páginas traen el mismo evento). */
export function sinRepetidos<T extends { id: string }>(eventos: T[]): T[] {
  const vistos = new Set<string>();
  return eventos.filter((e) => (vistos.has(e.id) ? false : (vistos.add(e.id), true)));
}

export async function listarEventos(filtros: FiltrosTimeline = {}): Promise<{
  eventos: EventoTimeline[];
  totalFiltrado: number;
  hayMas: boolean;
  /** Cursor de la siguiente página (null = ya no hay más). */
  siguiente: CursorTimeline | null;
}> {
  exigirApi();
  const filtrados = sinRepetidos(await todosLosEventos()).filter(
    (e) => !filtros.tipo || filtros.tipo === 'todo' || e.tipo === filtros.tipo,
  );
  const cursor = filtros.antesDe;
  const pendientes = cursor ? filtrados.filter((e) => vaDespues(e, cursor)) : filtrados;
  const eventos = pendientes.slice(0, TAMANO_PAGINA);
  const hayMas = pendientes.length > eventos.length;
  const ultimo = eventos[eventos.length - 1];
  return {
    eventos,
    totalFiltrado: filtrados.length,
    hayMas,
    siguiente: hayMas && ultimo ? { fecha: ultimo.fecha, id: ultimo.id } : null,
  };
}

/** CSV de los riegos reales. */
export async function exportarCsv(): Promise<string> {
  exigirApi();
  const riegos = await obtenerRiegosBackend();
  return riegosACsv(
    riegos.map((r) => ({
      inicio: r.inicio,
      zona: r.plantaId,
      origen: r.origen,
      duracionSeg: r.duracionSeg,
      volumenMl: r.volumenMl,
      humedadDetectada: r.humedadAntes,
    })),
  );
}
