import type { EventoTimeline, TipoEventoTimeline } from '../types';
import { riegosACsv } from '../utils/csv';
import { backendApiEnabled, solicitarApi } from './backendApi';
import { listarEscaneos } from './escaneosService';
import { mapearRiegoTimeline } from './telemetriaMapping';
import { obtenerRiegosBackend } from './telemetriaService';

// Timeline con datos reales de la API: riegos, alertas y diagnósticos (Azure IA). Sin datos de ejemplo.

const TAMANO_PAGINA = 10;
const INVERNADERO_ID = process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1';

export interface FiltrosTimeline {
  tipo?: TipoEventoTimeline | 'todo';
  pagina?: number;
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
  return eventos.sort((a, b) => b.fecha.localeCompare(a.fecha));
}

export async function listarEventos(filtros: FiltrosTimeline = {}): Promise<{
  eventos: EventoTimeline[];
  totalFiltrado: number;
  hayMas: boolean;
  siguientePagina: number | null;
}> {
  exigirApi();
  const filtrados = (await todosLosEventos()).filter(
    (e) => !filtros.tipo || filtros.tipo === 'todo' || e.tipo === filtros.tipo,
  );
  const pagina = filtros.pagina ?? 0;
  const inicio = pagina * TAMANO_PAGINA;
  const eventos = filtrados.slice(inicio, inicio + TAMANO_PAGINA);
  const hayMas = filtrados.length > inicio + eventos.length;
  return { eventos, totalFiltrado: filtrados.length, hayMas, siguientePagina: hayMas ? pagina + 1 : null };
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
