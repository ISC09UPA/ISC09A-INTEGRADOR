import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { encabezadoSesion, fijarTokenSesion, tokenSesionActual } from '../services/backendApi';

describe('token de la sesión', () => {
  afterEach(() => {
    fijarTokenSesion(null);
    jest.restoreAllMocks();
  });

  it('sin sesión no manda Authorization', () => {
    expect(encabezadoSesion()).toEqual({});
    expect(tokenSesionActual()).toBeNull();
  });

  it('con sesión lo manda como Bearer (lo usan el CSV y las teselas del mapa)', () => {
    fijarTokenSesion('abc.def.ghi');
    expect(encabezadoSesion()).toEqual({ Authorization: 'Bearer abc.def.ghi' });
    expect(tokenSesionActual()).toBe('abc.def.ghi');
  });

  it('exportar CSV manda el token', async () => {
    // backendApi lee la URL al cargarse: se carga de nuevo con la URL de prueba
    process.env.EXPO_PUBLIC_TELEMETRIA_API_URL = 'https://api.prueba';
    let api!: typeof import('../services/backendApi');
    jest.isolateModules(() => {
      api = require('../services/backendApi');
    });
    api.fijarTokenSesion('tok');
    const fetchFalso = jest.fn(async () => new Response('a,b\n1,2', { status: 200 }));
    globalThis.fetch = fetchFalso as unknown as typeof fetch;

    await expect(api.descargarCsvApi('/api/Lecturas/exportar.csv')).resolves.toBe('a,b\n1,2');

    const [, init] = fetchFalso.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });
});
