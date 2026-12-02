import { describe, expect, it } from '@jest/globals';
import { mapearRiegoApi, mapearRiegoTimeline, type RiegoApi } from '../services/telemetriaMapping';
import { resumenDelDia } from '../services/timelineMapping';
import { riegosACsv } from '../utils/csv';

const base: RiegoApi = {
  id: 7,
  invernaderoId: 1,
  zona: 'albahaca-1',
  fechaHoraInicio: new Date().toISOString(),
  duracionSegundos: 12,
  volumenMl: null,
  origen: 'manual',
  humedadDetectada: null,
  umbral: null,
};

describe('riego que llega sin volumenMl', () => {
  it('queda sin medición (undefined), no en 0 mL', () => {
    expect(mapearRiegoApi(base).volumenMl).toBeUndefined();
  });

  it('el timeline lo dice en vez de mostrar "0 mL" o "undefined mL"', () => {
    const evento = mapearRiegoTimeline(mapearRiegoApi(base));

    expect(evento.descripcion).toContain('sin medición de agua');
    expect(evento.descripcion).not.toMatch(/undefined|\b0 mL/);
  });

  it('con volumen muestra los mL y el nombre de la planta (no su id)', () => {
    const evento = mapearRiegoTimeline(mapearRiegoApi({ ...base, volumenMl: 180 }));

    expect(evento.descripcion).toMatch(/180 mL/);
    expect(evento.descripcion).not.toContain('albahaca-1');
  });

  it('el agua de hoy no se rompe con riegos sin medición', () => {
    const conVolumen = mapearRiegoTimeline(mapearRiegoApi({ ...base, id: 1, volumenMl: 150 }));
    const sinVolumen = mapearRiegoTimeline(mapearRiegoApi({ ...base, id: 2 }));

    const resumen = resumenDelDia([conVolumen, sinVolumen], Date.now());

    expect(resumen.riegos).toBe(2);
    expect(resumen.aguaMl).toBe(150);
  });

  it('en el CSV la celda queda vacía, no en 0', () => {
    const csv = riegosACsv([{ inicio: 'x', zona: 'z', origen: 'manual', duracionSeg: 12, volumenMl: undefined }]);

    expect(csv.split('\r\n')[1]).toBe('x,z,manual,12,,');
  });
});
