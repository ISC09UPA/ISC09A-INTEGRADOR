import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSolicitarApi = jest.fn<(path: string, init?: RequestInit) => Promise<unknown>>();

// API falsa: se revisa qué le manda la app a /api/Comandos
jest.mock('../services/backendApi', () => ({
  backendApiEnabled: true,
  solicitarApi: (path: string, init?: RequestInit) => mockSolicitarApi(path, init),
  descargarCsvApi: jest.fn(),
  BackendApiError: class extends Error {},
}));

import { regarAhora, RIEGO_MANUAL_ML_MAX, RIEGO_MANUAL_ML_MIN } from '../services/telemetriaService';

const respuestaOk = { accion: 'regar', status: 200, respuesta: { ok: true, mensaje: 'Riego manual de 180 mL iniciado' } };

function cuerpoEnviado(): Record<string, unknown> {
  const [, init] = mockSolicitarApi.mock.calls[0];
  return JSON.parse(String(init?.body));
}

describe('regarAhora', () => {
  beforeEach(() => {
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockResolvedValue(respuestaOk);
  });

  it('manda los mL elegidos a la Raspberry (antes se perdían)', async () => {
    await regarAhora('albahaca-1', 180, 'Ana');

    expect(mockSolicitarApi).toHaveBeenCalledTimes(1);
    expect(mockSolicitarApi.mock.calls[0][0]).toBe('/api/Comandos');
    expect(cuerpoEnviado()).toEqual({ accion: 'regar', volumenMl: 180 });
  });

  it.each([RIEGO_MANUAL_ML_MIN, RIEGO_MANUAL_ML_MAX])('acepta los límites (%p mL)', async (ml) => {
    await expect(regarAhora('albahaca-1', ml, 'Ana')).resolves.toMatchObject({ volumenMl: ml });
  });

  it.each([0, RIEGO_MANUAL_ML_MIN - 1, RIEGO_MANUAL_ML_MAX + 1, 180.5, Number.NaN])(
    'rechaza %p mL sin llamar a la API',
    async (ml) => {
      await expect(regarAhora('albahaca-1', ml, 'Ana')).rejects.toThrow('mL');
      expect(mockSolicitarApi).not.toHaveBeenCalled();
    },
  );

  it('si la Raspberry lo rechaza, muestra su mensaje', async () => {
    mockSolicitarApi.mockResolvedValue({ accion: 'regar', status: 409, respuesta: { ok: false, mensaje: 'Ya hay un riego en curso' } });

    await expect(regarAhora('albahaca-1', 180, 'Ana')).rejects.toThrow('Ya hay un riego en curso');
  });
});
