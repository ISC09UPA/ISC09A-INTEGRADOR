import { describe, expect, it } from '@jest/globals';
import {
  construirEstadoDispositivo,
  LIMITE_EN_LINEA_MS,
  type EstadoRaspberry,
} from '../services/telemetriaMapping';

const AHORA = Date.parse('2026-12-02T18:00:00Z');
const hace = (ms: number) => new Date(AHORA - ms).toISOString();

const rpi: EstadoRaspberry = {
  ok: true,
  fechaHora: hace(5_000),
  bomba: false,
  ventilador: true,
  lampara: false,
  riegoAutomatico: true,
  sinAgua: false,
  humedadMinima: 35,
  humedadObjetivo: 60,
};

describe('construirEstadoDispositivo', () => {
  it('lámpara: estado y modo (auto/manual) de la Raspberry; null si no lo dice', () => {
    expect(construirEstadoDispositivo({ ...rpi, lampara: true, lamparaModo: 'manual' }, undefined, AHORA))
      .toMatchObject({ leds: true, lamparaAuto: false });
    expect(construirEstadoDispositivo({ ...rpi, lamparaModo: 'auto' }, undefined, AHORA))
      .toMatchObject({ leds: false, lamparaAuto: true });
    expect(construirEstadoDispositivo(rpi, undefined, AHORA).lamparaAuto).toBeNull();
    expect(construirEstadoDispositivo(null, undefined, AHORA)).toMatchObject({ leds: null, lamparaAuto: null });
  });

  it('si la Raspberry contesta, usa lo que dijo', () => {
    const estado = construirEstadoDispositivo(rpi, hace(10_000), AHORA);

    expect(estado).toMatchObject({
      online: true,
      respondeComandos: true,
      bomba: false,
      ventilador: true,
      leds: false,
      modoAuto: true,
      sinAgua: false,
      humedadMinima: 35,
      ultimaSync: rpi.fechaHora,
      ledIndicador: 'verde',
    });
  });

  it('si no contesta pero manda lecturas, está en línea y lo demás es desconocido (null)', () => {
    const estado = construirEstadoDispositivo(null, hace(30_000), AHORA);

    expect(estado.online).toBe(true);
    expect(estado.respondeComandos).toBe(false);
    // Antes se inventaba bomba/ventilador = false y modo automático = true
    expect(estado.bomba).toBeNull();
    expect(estado.ventilador).toBeNull();
    expect(estado.leds).toBeNull();
    expect(estado.modoAuto).toBeNull();
    expect(estado.sinAgua).toBeUndefined();
    expect(estado.humedadMinima).toBeUndefined();
  });

  it('sin respuesta y con la última lectura vieja, está fuera de línea (LED rojo)', () => {
    const estado = construirEstadoDispositivo(null, hace(LIMITE_EN_LINEA_MS + 1), AHORA);

    expect(estado.online).toBe(false);
    expect(estado.ledIndicador).toBe('rojo');
  });

  it('sin respuesta y sin lecturas, está fuera de línea y sin fecha', () => {
    const estado = construirEstadoDispositivo(null, undefined, AHORA);

    expect(estado.online).toBe(false);
    expect(estado.ultimaSync).toBe('');
  });

  it('una fecha de lectura inválida no la pone en línea', () => {
    expect(construirEstadoDispositivo(null, 'no-es-fecha', AHORA).online).toBe(false);
  });

  it('LED azul con la bomba encendida y amarillo sin agua', () => {
    expect(construirEstadoDispositivo({ ...rpi, bomba: true }, undefined, AHORA).ledIndicador).toBe('azul');
    expect(construirEstadoDispositivo({ ...rpi, sinAgua: true }, undefined, AHORA).ledIndicador).toBe('amarillo');
  });

  it('respuesta parcial: lo que no mandó queda desconocido, no en false', () => {
    const estado = construirEstadoDispositivo({ ok: true, bomba: true }, undefined, AHORA);

    expect(estado.bomba).toBe(true);
    expect(estado.ventilador).toBeNull();
    expect(estado.modoAuto).toBeNull();
  });
});
