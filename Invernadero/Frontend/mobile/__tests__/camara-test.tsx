import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';

const mockSolicitarApi = jest.fn<(path: string) => Promise<unknown>>();

jest.mock('../services/backendApi', () => {
  class BackendApiError extends Error {
    status?: number;
    constructor(message: string, codigo?: number) {
      super(message);
      this.status = codigo;
    }
  }
  return {
    backendApiEnabled: true,
    urlBaseApi: 'https://api.prueba',
    encabezadoSesion: () => ({ Authorization: 'Bearer token-de-prueba' }),
    conSesion: (f: object) => ({ ...f, headers: { Authorization: 'Bearer token-de-prueba' } }),
    solicitarApi: (path: string) => mockSolicitarApi(path),
    BackendApiError,
  };
});
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

import { LiveFeed } from '@/components/LiveFeed';
import { BackendApiError } from '../services/backendApi';
import { ultimaFoto } from '../services/camaraService';

const foto = { id: 42, invernaderoId: 1, fechaHora: new Date(Date.now() - 5 * 60_000).toISOString(), bytes: 1234 };

function conConsultas(ui: React.ReactElement) {
  // gcTime infinito: sin temporizadores pendientes al terminar la prueba
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return <QueryClientProvider client={cliente}>{ui}</QueryClientProvider>;
}

describe('ultimaFoto', () => {
  beforeEach(() => {
    mockSolicitarApi.mockReset();
  });

  it('arma la URL de la imagen con su Id, sin el token (los datos se guardan en el teléfono)', async () => {
    mockSolicitarApi.mockResolvedValue(foto);

    const resultado = await ultimaFoto();

    expect(mockSolicitarApi.mock.calls[0][0]).toMatch(/^\/api\/Fotos\/ultima\?invernaderoId=\d+$/);
    const enCache = `foto-camara-${foto.id}`;
    expect(resultado?.fuente).toEqual({
      uri: 'https://api.prueba/api/Fotos/42/imagen',
      cacheKey: enCache,
    });
  });

  it('404 = la cámara todavía no ha mandado fotos (null, no error)', async () => {
    mockSolicitarApi.mockRejectedValue(new BackendApiError('no hay', 404));

    await expect(ultimaFoto()).resolves.toBeNull();
  });

  it('otros errores sí se reportan', async () => {
    mockSolicitarApi.mockRejectedValue(new BackendApiError('caída', 503));

    await expect(ultimaFoto()).rejects.toThrow('caída');
  });
});

describe('LiveFeed con API', () => {
  beforeEach(() => {
    mockSolicitarApi.mockReset();
  });

  it('muestra la foto real con su antigüedad (ya no las imágenes de demostración)', async () => {
    mockSolicitarApi.mockResolvedValue(foto);

    await render(conConsultas(<LiveFeed online />));

    expect(await screen.findByLabelText('Última foto de la cámara del invernadero')).toBeTruthy();
    expect(screen.getByText(/^Cámara · Hace 5 min$/)).toBeTruthy();
    expect(screen.queryByText(/Demo/)).toBeNull();
  });

  it('sin fotos todavía lo dice', async () => {
    mockSolicitarApi.mockRejectedValue(new BackendApiError('no hay', 404));

    await render(conConsultas(<LiveFeed online />));

    expect(await screen.findByText('La cámara todavía no ha mandado fotos')).toBeTruthy();
  });

  it('con la Raspberry desconectada sigue mostrando la última foto, marcada', async () => {
    mockSolicitarApi.mockResolvedValue(foto);

    await render(conConsultas(<LiveFeed online={false} />));

    expect(await screen.findByText(/sin conexión/)).toBeTruthy();
  });
});
