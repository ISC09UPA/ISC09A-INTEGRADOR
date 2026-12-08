import { describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn() },
  useLocalSearchParams: () => ({ id: '42' }),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockSolicitarApi = jest.fn<(ruta: string) => Promise<unknown>>();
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
    siNoAutorizado: jest.fn(),
    solicitarApi: (ruta: string) => mockSolicitarApi(ruta),
    BackendApiError,
  };
});

// eslint-disable-next-line import/first
import { FichaDiagnostico } from '@/components/diagnostico/FichaDiagnostico';
// eslint-disable-next-line import/first
import { FilaDiagnostico } from '@/components/diagnostico/FilaDiagnostico';
// eslint-disable-next-line import/first
import { BackendApiError } from '../services/backendApi';
// eslint-disable-next-line import/first
import DetalleDiagnostico from '../src/app/diagnostico/[id]';
// eslint-disable-next-line import/first
import { aEscaneo, idDiagnostico, obtenerDiagnostico, type DiagnosticoApi } from '../services/escaneosService';

const DIAG: DiagnosticoApi = {
  id: 42,
  fechaHora: new Date().toISOString(),
  especie: 'Lavanda',
  probabilidadEspecie: 0.913,
  estado: 'sana',
  nivel: 'ok',
  recomendacion: 'Planta sana.',
  origen: 'camara',
};

describe('servicio', () => {
  it('idDiagnostico saca el id numérico de la API', () => {
    expect(idDiagnostico({ id: 'diag-42' })).toBe(42);
    expect(idDiagnostico({ id: 'local-1' })).toBeNull();
  });

  it('obtenerDiagnostico usa GET /api/Diagnosticos/{id} y 404 → null', async () => {
    mockSolicitarApi.mockResolvedValueOnce(DIAG);
    expect((await obtenerDiagnostico(42))?.especie).toBe('Lavanda');
    expect(mockSolicitarApi).toHaveBeenLastCalledWith('/api/Diagnosticos/42');

    mockSolicitarApi.mockRejectedValueOnce(new BackendApiError('No encontrado', 404));
    await expect(obtenerDiagnostico(999)).resolves.toBeNull();
  });
});

describe('ficha del diagnóstico', () => {
  it('muestra especie, nombre científico, certeza, salud, condiciones, perfil, origen y "Dónde conseguirla"', async () => {
    await render(<FichaDiagnostico escaneo={aEscaneo(DIAG)} />);

    expect(screen.getByText('Lavanda')).toBeTruthy();
    expect(screen.getByText('Lavandula angustifolia Mill.')).toBeTruthy();
    expect(screen.getByText('91.3% Certeza')).toBeTruthy();
    expect(screen.getByText('sana · Planta sana.')).toBeTruthy();
    expect(screen.getByText('Condiciones óptimas de cultivo')).toBeTruthy();
    expect(screen.getByText('20% - 40%')).toBeTruthy();
    expect(screen.getByText('Perfil Agronómico')).toBeTruthy();
    expect(screen.getByText(/Cámara del invernadero · /)).toBeTruthy();
    expect(screen.getByText('Dónde conseguirla')).toBeTruthy();
  });

  it('una especie fuera del catálogo no muestra condiciones ni perfil inventados', async () => {
    await render(<FichaDiagnostico escaneo={aEscaneo({ ...DIAG, especie: 'Rara', origen: 'app' })} />);
    expect(screen.queryByText('Condiciones óptimas de cultivo')).toBeNull();
    expect(screen.queryByText('Perfil Agronómico')).toBeNull();
    expect(screen.getByText(/Foto del teléfono · /)).toBeTruthy();
  });
});

describe('fila del historial', () => {
  it('al tocarla abre /diagnostico/[id]', async () => {
    await render(<FilaDiagnostico escaneo={aEscaneo(DIAG)} />);
    await fireEvent.press(screen.getByLabelText('Ver diagnóstico de Lavanda'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/diagnostico/[id]', params: { id: '42' } });
  });

  it('distingue la cámara del invernadero de una foto del teléfono', async () => {
    await render(<FilaDiagnostico escaneo={aEscaneo(DIAG)} />);
    expect(screen.getByText('Cámara del invernadero')).toBeTruthy();

    await render(<FilaDiagnostico escaneo={aEscaneo({ ...DIAG, id: 43, origen: 'app' })} />);
    expect(screen.getByText('Foto del teléfono')).toBeTruthy();
    expect(screen.queryByText('Cámara del invernadero')).toBeNull();
  });

  it('miniatura de la foto con la sesión y en caché; sin foto, un ícono de planta', async () => {
    await render(<FilaDiagnostico escaneo={aEscaneo({ ...DIAG, tieneFoto: true })} />);
    const foto = screen.getByLabelText('Foto de Lavanda');
    const enCache = `foto-diagnostico-${DIAG.id}`;
    expect(foto.props.source[0]).toMatchObject({
      uri: 'https://api.prueba/api/Diagnosticos/42/imagen',
      cacheKey: enCache,
      headers: { Authorization: 'Bearer token-de-prueba' },
    });
    expect(screen.queryByTestId('miniatura-sin-foto')).toBeNull();

    await render(<FilaDiagnostico escaneo={aEscaneo(DIAG)} />);
    expect(screen.queryByLabelText('Foto de Lavanda')).toBeNull();
    expect(screen.getByTestId('miniatura-sin-foto')).toBeTruthy();
  });

  it('si la foto ya no carga (borrada por antigüedad), queda el ícono', async () => {
    await render(<FilaDiagnostico escaneo={aEscaneo({ ...DIAG, tieneFoto: true })} />);
    await fireEvent(screen.getByLabelText('Foto de Lavanda'), 'error', { nativeEvent: { error: '404' } });
    expect(screen.getByTestId('miniatura-sin-foto')).toBeTruthy();
  });
});

describe('foto del diagnóstico (Bloque 9)', () => {
  it('con foto: se pide a /api/Diagnosticos/{id}/imagen con la sesión, nunca con una URL pública', () => {
    expect(aEscaneo({ ...DIAG, tieneFoto: true }).fotoApi).toEqual({
      uri: 'https://api.prueba/api/Diagnosticos/42/imagen',
      cacheKey: `foto-diagnostico-${DIAG.id}`,
    });
    expect(aEscaneo(DIAG).fotoApi).toBeUndefined();
  });

  function pantalla() {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    return (
      <QueryClientProvider client={cliente}>
        <DetalleDiagnostico />
      </QueryClientProvider>
    );
  }

  it('el detalle muestra la foto guardada', async () => {
    mockSolicitarApi.mockResolvedValueOnce({ ...DIAG, tieneFoto: true });
    await render(pantalla());
    expect(await screen.findByLabelText('Foto del diagnóstico')).toBeTruthy();
  });

  it('sin foto guardada no muestra el espacio de la foto', async () => {
    mockSolicitarApi.mockResolvedValueOnce(DIAG);
    await render(pantalla());
    expect(await screen.findByText('Lavanda')).toBeTruthy();
    expect(screen.queryByLabelText('Foto del diagnóstico')).toBeNull();
  });
});
