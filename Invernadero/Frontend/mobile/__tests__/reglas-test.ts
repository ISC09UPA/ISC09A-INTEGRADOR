import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AjustesRaspberry, EstadoDispositivo, Regla } from '../types';

const mockEstado = jest.fn<() => Promise<Partial<EstadoDispositivo>>>();
const mockGuardarAjustes = jest.fn<(c: Partial<AjustesRaspberry>) => Promise<AjustesRaspberry>>();
const mockModoAuto = jest.fn<(activo: boolean) => Promise<unknown>>();

jest.mock('../services/backendApi', () => ({ backendApiEnabled: true }));
jest.mock('../services/telemetriaService', () => ({
  estadoDispositivo: () => mockEstado(),
  guardarAjustesRaspberry: (c: Partial<AjustesRaspberry>) => mockGuardarAjustes(c),
  establecerModoAuto: (a: boolean) => mockModoAuto(a),
}));
// Base de datos local en memoria (la real usa AsyncStorage)
jest.mock('../services/bd', () => {
  const { REGLAS_SEMILLA } = jest.requireActual<typeof import('../src/mocks/datos')>('../src/mocks/datos');
  const bd = { reglas: structuredClone(REGLAS_SEMILLA) };
  return {
    espera: async () => undefined,
    leer: async () => bd,
    escribir: async (mutar: (b: typeof bd) => void) => mutar(bd),
  };
});

import { ajustesDeRegla, sincronizarConRaspberry } from '../services/reglasRaspberry';
import { alternarRegla, eliminarRegla, guardarRegla, listarReglas } from '../services/reglasService';

const AJUSTES: AjustesRaspberry = {
  humedadMinima: 40,
  humedadObjetivo: 65,
  temperaturaVentiladorOn: 31,
  temperaturaVentiladorOff: 27,
  nivelMinimo: 12,
};

const porId = (reglas: Regla[], id: string) => reglas.find((r) => r.id === id)!;

describe('sincronizarConRaspberry / ajustesDeRegla', () => {
  const reglas: Regla[] = [
    { id: 'r-riego-sequedad', nombre: 'Riego', categoria: 'riego', activa: true, prioridad: 'alta',
      si: { sensor: 'humedadSuelo', operador: '<', umbral: '35' },
      entonces: { actuador: 'bomba', accion: 'regar_volumen', hastaValor: 60 } },
    { id: 'r-luces-fotoperiodo', nombre: 'Luces', categoria: 'iluminacion', activa: true, prioridad: 'baja',
      si: { sensor: 'horario', operador: 'entre', umbral: '07:00-21:00' },
      entonces: { actuador: 'leds', accion: 'encender' } },
  ];

  it('las reglas de la Raspberry toman sus umbrales reales; las demás quedan "solo en el teléfono"', () => {
    const resultado = sincronizarConRaspberry(reglas, AJUSTES, false);

    const riego = porId(resultado, 'r-riego-sequedad');
    expect(riego.enRaspberry).toBe(true);
    expect(riego.si.umbral).toBe('40');
    expect(riego.entonces.hastaValor).toBe(65);
    expect(riego.activa).toBe(false); // modo automático pausado en la Raspberry
    expect(porId(resultado, 'r-luces-fotoperiodo').enRaspberry).toBe(false);
  });

  it('sin respuesta de la Raspberry se quedan los valores guardados', () => {
    expect(porId(sincronizarConRaspberry(reglas, undefined, null), 'r-riego-sequedad').si.umbral).toBe('35');
  });

  it('arma los ajustes de la regla de riego (mínimo y objetivo)', () => {
    expect(ajustesDeRegla(reglas[0])).toEqual({ humedadMinima: 35, humedadObjetivo: 60 });
    expect(ajustesDeRegla(reglas[1])).toBeNull();
  });

  it('un umbral que no es número da un error claro', () => {
    expect(() => ajustesDeRegla({ ...reglas[0], si: { ...reglas[0].si, umbral: 'abc' } })).toThrow('número');
  });
});

describe('reglasService con la Raspberry', () => {
  beforeEach(() => {
    mockEstado.mockReset();
    mockGuardarAjustes.mockReset();
    mockModoAuto.mockReset();
    mockEstado.mockResolvedValue({ ajustes: AJUSTES, modoAuto: true });
    mockGuardarAjustes.mockImplementation(async (c) => ({ ...AJUSTES, ...c }));
    mockModoAuto.mockResolvedValue({});
  });

  it('listar muestra los umbrales con los que trabaja la Raspberry', async () => {
    const reglas = await listarReglas();

    expect(porId(reglas, 'r-ventilador-calor').si.umbral).toBe('31');
    expect(porId(reglas, 'r-ventilador-frio').si.umbral).toBe('27');
    expect(porId(reglas, 'r-bloqueo-deposito').si.umbral).toBe('12');
  });

  it('si la Raspberry no contesta, igual lista las reglas', async () => {
    mockEstado.mockRejectedValue(new Error('offline'));

    await expect(listarReglas()).resolves.toHaveLength(6);
  });

  it('guardar una regla de la Raspberry le manda el nuevo umbral', async () => {
    const regla = porId(await listarReglas(), 'r-ventilador-calor');

    await guardarRegla({ ...regla, si: { ...regla.si, umbral: '33' } });

    expect(mockGuardarAjustes).toHaveBeenCalledWith({ temperaturaVentiladorOn: 33 });
  });

  it('si la Raspberry rechaza el umbral, no se guarda en el teléfono y se ve el motivo', async () => {
    mockGuardarAjustes.mockRejectedValue(new Error('Ajuste inválido: el ventilador debe apagarse abajo'));
    const regla = porId(await listarReglas(), 'r-ventilador-frio');

    await expect(guardarRegla({ ...regla, si: { ...regla.si, umbral: '40' } })).rejects.toThrow('Ajuste inválido');
    mockGuardarAjustes.mockImplementation(async (c) => ({ ...AJUSTES, ...c }));
    expect(porId(await listarReglas(), 'r-ventilador-frio').si.umbral).toBe('27');
  });

  it('una regla nueva del usuario se guarda solo en el teléfono (no se manda a la Raspberry)', async () => {
    const base = porId(await listarReglas(), 'r-ventilador-calor');

    const nueva = await guardarRegla({ ...base, id: undefined, nombre: 'Mía' });

    expect(mockGuardarAjustes).not.toHaveBeenCalled();
    expect(porId(await listarReglas(), nueva.id).enRaspberry).toBe(false);
  });

  it('el switch del riego pausa o reanuda el riego automático de la Raspberry', async () => {
    await alternarRegla('r-riego-sequedad', false);

    expect(mockModoAuto).toHaveBeenCalledWith(false);
  });

  it('las demás reglas de la Raspberry no se pueden apagar ni eliminar', async () => {
    await expect(alternarRegla('r-ventilador-calor', false)).rejects.toThrow('no apagarla');
    await expect(eliminarRegla('r-ventilador-calor')).rejects.toThrow('no se puede eliminar');
  });
});
