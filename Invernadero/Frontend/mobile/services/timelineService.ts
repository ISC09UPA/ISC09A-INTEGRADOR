
import { simulador } from '@/mocks/simulador';
import type { EventoTimeline } from '../types';
import { eventoACsv, riegosACsv } from '../utils/csv';
import { backendApiEnabled, solicitarApi } from './backendApi';
import { espera } from './bd';
import { mapearRiegoTimeline } from './telemetriaMapping';
import { obtenerRiegosBackend } from './telemetriaService';
import {
  combinarEventos,
  filtrarYPaginar,
  type AlertaApi,
  type FiltrosTimeline,
  type PaginaTimeline,
} from './timelineMapping';

export type { FiltrosTimeline, PaginaTimeline } from './timelineMapping';

const INVERNADERO_ID = Number.parseInt(process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1', 10);

/** Máximo que acepta GET /api/Alertas. */
const LIMITE_ALERTAS = 200;

/**
 * Riegos (GET /api/Riegos) y alertas (GET /api/Alertas) del invernadero, juntos y ordenados.
 * Si las alertas fallan, el timeline sigue mostrando los riegos.
 */
async function eventosBackend(): Promise<EventoTimeline[]> {
  const [riegos, alertas] = await Promise.allSettled([
    obtenerRiegosBackend(),
    solicitarApi<AlertaApi[]>(`/api/Alertas?invernaderoId=${INVERNADERO_ID}&limite=${LIMITE_ALERTAS}`),
  ]);
  if (riegos.status === 'rejected') throw riegos.reason;

  return combinarEventos(
    riegos.value.map(mapearRiegoTimeline),
    alertas.status === 'fulfilled' ? alertas.value : [],
  );
}

export async function listarEventos(filtros: FiltrosTimeline = {}): Promise<PaginaTimeline> {
  if (backendApiEnabled) {
    return filtrarYPaginar(await eventosBackend(), filtros, Date.now());
  }

  await espera(filtros.pagina ? 350 : 250);
  const todos = simulador.todosLosEventos().sort((a, b) => b.fecha.localeCompare(a.fecha));
  return filtrarYPaginar(todos, filtros, Date.now());
}

export async function exportarCsv(): Promise<string> {
  if (backendApiEnabled) {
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

  const todos = simulador
    .todosLosEventos()
    .sort((a, b) => b.fecha.localeCompare(a.fecha));

  return eventoACsv(todos);
}

export async function limpiarHistorial(): Promise<void> {
  if (backendApiEnabled) {
    throw new Error('No se puede borrar el historial del Backend desde la app.');
  }

  await espera(300);
  simulador.limpiarHistorial();
}
