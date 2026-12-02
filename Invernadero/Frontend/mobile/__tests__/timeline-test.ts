import { describe, expect, it } from '@jest/globals';
import {
  alertaAEvento,
  combinarEventos,
  filtrarYPaginar,
  resumenDelDia,
  TAMANO_PAGINA,
  type AlertaApi,
} from '../services/timelineMapping';
import type { EventoTimeline } from '../types';

const AHORA = new Date(2026, 11, 2, 18, 0, 0).getTime(); // 2 dic 2026, 18:00 hora local
const HORA = 3_600_000;
const DIA = 24 * HORA;
const hace = (ms: number) => new Date(AHORA - ms).toISOString();

const riego = (id: string, haceMs: number, volumenMl = 180, plantaId = 'albahaca-1'): EventoTimeline => ({
  id,
  tipo: 'riego',
  titulo: 'Riego manual',
  descripcion: '',
  fecha: hace(haceMs),
  plantaId,
  volumenMl,
});

const alerta = (id: number, tipo: string, haceMs: number, valor?: number): AlertaApi => ({
  id,
  tipo,
  nivel: 'advertencia',
  titulo: `Alerta ${tipo}`,
  mensaje: 'mensaje',
  valor,
  fechaHora: hace(haceMs),
  leida: false,
});

describe('alertaAEvento', () => {
  it('cada tipo de alerta va a su categoría del timeline', () => {
    expect(alertaAEvento(alerta(1, 'deposito_vacio', 0))?.tipo).toBe('alerta');
    expect(alertaAEvento(alerta(2, 'estres_hidrico', 0))?.tipo).toBe('alerta');
    expect(alertaAEvento(alerta(3, 'dispositivo_desconectado', 0))?.tipo).toBe('alerta');
    expect(alertaAEvento(alerta(4, 'temperatura_alta', 0))?.tipo).toBe('clima');
    expect(alertaAEvento(alerta(5, 'enfermedad_detectada', 0))?.tipo).toBe('ia');
  });

  it('"riego_realizado" no se duplica (el riego ya viene de /api/Riegos)', () => {
    expect(alertaAEvento(alerta(6, 'riego_realizado', 0))).toBeNull();
  });

  it('pasa el valor al dato que muestra la tarjeta', () => {
    expect(alertaAEvento(alerta(7, 'deposito_vacio', 0, 8))?.nivelDepositoPct).toBe(8);
    expect(alertaAEvento(alerta(8, 'temperatura_alta', 0, 34.5))?.picoTemperaturaC).toBe(34.5);
  });

  it('el id no choca con el de un riego con el mismo número', () => {
    expect(alertaAEvento(alerta(1, 'deposito_vacio', 0))?.id).toBe('alerta-1');
  });
});

describe('combinarEventos', () => {
  it('junta riegos y alertas, más recientes primero', () => {
    const todos = combinarEventos(
      [riego('1', 3 * HORA), riego('2', 1 * HORA)],
      [alerta(10, 'deposito_vacio', 2 * HORA), alerta(11, 'riego_realizado', 1 * HORA)],
    );

    expect(todos.map((e) => e.id)).toEqual(['2', 'alerta-10', '1']);
  });
});

describe('filtrarYPaginar', () => {
  it('aplica el rango de fechas ANTES de paginar (no salen páginas vacías)', () => {
    // 15 eventos viejos (hace 10 días) arriba de 3 recientes no deben ocupar la primera página
    const viejos = Array.from({ length: 15 }, (_, i) => riego(`v${i}`, 10 * DIA + i));
    const recientes = [riego('r1', HORA), riego('r2', 2 * HORA), riego('r3', 3 * HORA)];
    const todos = combinarEventos([...viejos, ...recientes], []);

    const pagina = filtrarYPaginar(todos, { desde: hace(7 * DIA), pagina: 0 }, AHORA);

    expect(pagina.eventos.map((e) => e.id)).toEqual(['r1', 'r2', 'r3']);
    expect(pagina.totalFiltrado).toBe(3);
    expect(pagina.hayMas).toBe(false);
  });

  it('pagina de 10 en 10 e indica la siguiente', () => {
    const todos = Array.from({ length: 23 }, (_, i) => riego(`${i}`, i * HORA));

    const p0 = filtrarYPaginar(todos, { pagina: 0 }, AHORA);
    const p2 = filtrarYPaginar(todos, { pagina: 2 }, AHORA);

    expect(p0.eventos).toHaveLength(TAMANO_PAGINA);
    expect(p0.siguientePagina).toBe(1);
    expect(p2.eventos).toHaveLength(3);
    expect(p2.siguientePagina).toBeNull();
  });

  it('filtra por tipo y por planta', () => {
    const todos = combinarEventos(
      [riego('1', HORA, 100, 'albahaca-1'), riego('2', HORA, 100, 'menta-1')],
      [alerta(1, 'temperatura_alta', HORA)],
    );

    expect(filtrarYPaginar(todos, { tipo: 'clima' }, AHORA).eventos.map((e) => e.id)).toEqual(['alerta-1']);
    expect(filtrarYPaginar(todos, { plantaId: 'menta-1' }, AHORA).eventos.map((e) => e.id)).toEqual(['2']);
  });
});

describe('resumenDelDia', () => {
  it('cuenta riegos, agua y alertas de hoy sobre TODOS los eventos', () => {
    const hoy = Array.from({ length: 12 }, (_, i) => riego(`h${i}`, i * 60_000, 100)); // más de una página
    const ayer = riego('ayer', 20 * HORA, 999);
    const todos = combinarEventos([...hoy, ayer], [alerta(1, 'estres_hidrico', HORA), alerta(2, 'temperatura_alta', HORA)]);

    const resumen = resumenDelDia(todos, AHORA);

    expect(resumen.riegos).toBe(12);
    expect(resumen.aguaMl).toBe(1200);
    expect(resumen.alertas).toBe(2);
    expect(resumen.ultimoRiego).toBe(hace(0));
  });

  it('sin riegos: último riego en null (la pantalla muestra "—")', () => {
    expect(resumenDelDia([], AHORA)).toEqual({ riegos: 0, aguaMl: 0, alertas: 0, ultimoRiego: null });
  });
});
