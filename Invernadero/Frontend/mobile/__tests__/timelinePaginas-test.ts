import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSolicitarApi = jest.fn<(path: string) => Promise<unknown>>();

jest.mock('../services/backendApi', () => ({
  backendApiEnabled: true,
  solicitarApi: (path: string) => mockSolicitarApi(path),
  BackendApiError: class extends Error {},
}));

/* eslint-disable import/first */
import { compararEventos, listarEventos, sinRepetidos } from '../services/timelineService';
import type { EventoTimeline } from '../types';
/* eslint-enable import/first */

const BASE = Date.parse('2026-12-05T12:00:00Z');

/** Alerta de la API con id n, n minutos después de BASE (más grande = más reciente). */
const alerta = (n: number, fecha = new Date(BASE + n * 60_000).toISOString()) => ({
  id: n,
  tipo: 'humedad_baja',
  nivel: 'advertencia',
  titulo: `Alerta ${n}`,
  mensaje: 'm',
  fechaHora: fecha,
});

let alertas: ReturnType<typeof alerta>[];

const ids = (eventos: EventoTimeline[]) => eventos.map((e) => e.id);

describe('Timeline por cursor (fecha + id)', () => {
  beforeEach(() => {
    alertas = Array.from({ length: 15 }, (_, i) => alerta(i + 1));
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockImplementation(async (ruta) => {
      if (ruta.startsWith('/api/Alertas')) return [...alertas];
      if (ruta.startsWith('/api/Riegos')) return [];
      throw new Error('sin diagnósticos'); // el timeline sigue sin ellos
    });
  });

  it('página 0, llega un evento nuevo, página 1: sin repetidos ni eventos perdidos', async () => {
    const pagina0 = await listarEventos({ tipo: 'todo' });
    expect(ids(pagina0.eventos)).toEqual(['alerta-15', 'alerta-14', 'alerta-13', 'alerta-12', 'alerta-11',
      'alerta-10', 'alerta-9', 'alerta-8', 'alerta-7', 'alerta-6']);
    expect(pagina0.siguiente).toEqual({ fecha: alertas[5].fechaHora, id: 'alerta-6' });

    // Entre una página y otra llega una alerta nueva (con número de página, alerta-6 se repetía)
    alertas.push(alerta(16));

    const pagina1 = await listarEventos({ tipo: 'todo', antesDe: pagina0.siguiente });
    expect(ids(pagina1.eventos)).toEqual(['alerta-5', 'alerta-4', 'alerta-3', 'alerta-2', 'alerta-1']);
    expect(pagina1.hayMas).toBe(false);
    expect(pagina1.siguiente).toBeNull();

    const juntas = ids([...pagina0.eventos, ...pagina1.eventos]);
    expect(new Set(juntas).size).toBe(juntas.length);
    expect([...juntas].sort()).toEqual(Array.from({ length: 15 }, (_, i) => `alerta-${i + 1}`).sort());

    // La nueva aparece arriba al refrescar
    expect((await listarEventos({ tipo: 'todo' })).eventos[0].id).toBe('alerta-16');
  });

  it('con la misma fecha en el corte de página, el id desempata y no se repite ni se pierde ninguno', async () => {
    const misma = new Date(BASE).toISOString();
    alertas = Array.from({ length: 12 }, (_, i) => alerta(i + 1, misma));

    const pagina0 = await listarEventos({});
    const pagina1 = await listarEventos({ antesDe: pagina0.siguiente });

    const juntas = ids([...pagina0.eventos, ...pagina1.eventos]);
    expect(juntas).toHaveLength(12);
    expect(new Set(juntas).size).toBe(12);
  });

  it('también por tipo', async () => {
    const pagina0 = await listarEventos({ tipo: 'riego' });
    expect(pagina0).toMatchObject({ eventos: [], totalFiltrado: 0, hayMas: false, siguiente: null });
  });

  it('sinRepetidos se queda con el primero', () => {
    const lista = [
      { id: 'alerta-15', titulo: 'primera' },
      { id: 'alerta-14', titulo: 'x' },
      { id: 'alerta-15', titulo: 'repetida' },
    ];
    expect(sinRepetidos(lista)).toEqual([lista[0], lista[1]]);
  });

  it('orden: más reciente primero; con la misma fecha, por id', () => {
    const a = { id: 'b', fecha: '2026-12-05T12:00:00Z' };
    const b = { id: 'a', fecha: '2026-12-05T12:00:00Z' };
    const viejo = { id: 'z', fecha: '2026-12-04T12:00:00Z' };
    expect([viejo, b, a].sort(compararEventos)).toEqual([a, b, viejo]);
  });
});
