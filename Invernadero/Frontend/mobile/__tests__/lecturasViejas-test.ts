import { describe, expect, it } from '@jest/globals';
import { mapearLecturasActuales, type LecturaApi } from '../services/telemetriaMapping';
import { ultimaHace } from '../utils/valoresSensor';

const AHORA = Date.parse('2026-12-02T12:00:00Z');
const hace = (min: number) => new Date(AHORA - min * 60_000).toISOString();

function lectura(tipo: string, valor: number, fechaHora: string, extra: Partial<LecturaApi> = {}): LecturaApi {
  return { id: 1, sensorId: 'S', tipo, valor, unidad: '%', invernaderoId: 1, fechaHora, ...extra };
}

describe('mapearLecturasActuales con lecturas viejas', () => {
  it('lo que la API marca como no vigente queda sin valor y con su fecha en "viejas"', () => {
    const r = mapearLecturasActuales(
      [
        lectura('humedad_suelo', 100, hace(2 * 24 * 60), { vigente: false }),
        lectura('temperatura', 23.7, hace(6), { vigente: false }),
        lectura('luz', 7430, hace(1), { vigente: true }),
      ],
      AHORA,
    );

    expect(r.humedadSuelo).toBeUndefined();
    expect(r.temperatura).toBeUndefined();
    expect(r.luz).toBe(7430);
    expect(r.viejas).toEqual({ humedadSuelo: hace(2 * 24 * 60), temperatura: hace(6) });
  });

  it('se respeta la vigencia de la API aunque sea distinta de 5 min', () => {
    const r = mapearLecturasActuales([lectura('temperatura', 20, hace(8), { vigente: true, minutosVigencia: 10 })], AHORA);
    expect(r.temperatura).toBe(20);
    expect(r.viejas).toBeUndefined();
  });

  it('si la API no manda "vigente", se usan 5 minutos', () => {
    const r = mapearLecturasActuales(
      [lectura('nivel_deposito', 40, hace(4)), lectura('caudal', 1.2, hace(6))],
      AHORA,
    );
    expect(r.nivelDeposito).toBe(40);
    expect(r.caudalLmin).toBeUndefined();
    expect(r.viejas).toEqual({ caudalLmin: hace(6) });
  });

  it('un flotador viejo no dice "sin agua"', () => {
    const r = mapearLecturasActuales([lectura('flotador_vacio', 1, hace(30), { vigente: false })], AHORA);
    expect(r.flotadorVacio).toBeUndefined();
  });
});

describe('ultimaHace', () => {
  it.each([
    [hace(0.5), 'última hace 1 min'],
    [hace(7), 'última hace 7 min'],
    [hace(3 * 60 + 5), 'última hace 3 h'],
    [hace(24 * 60), 'última hace 1 día'],
    [hace(2 * 24 * 60 + 30), 'última hace 2 días'],
  ])('%s -> %s', (fecha, texto) => {
    expect(ultimaHace(fecha, AHORA)).toBe(texto);
  });

  it('sin fecha válida no muestra nada', () => {
    expect(ultimaHace(undefined, AHORA)).toBeUndefined();
    expect(ultimaHace('no-es-fecha', AHORA)).toBeUndefined();
  });
});
