import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn() } }));

const mockSolicitarApi = jest.fn<(ruta: string) => Promise<unknown>>();
jest.mock('../services/backendApi', () => {
  class BackendApiError extends Error {
    status?: number;
    constructor(message: string, codigo?: number) {
      super(message);
      this.status = codigo;
    }
  }
  return { backendApiEnabled: true, solicitarApi: (ruta: string) => mockSolicitarApi(ruta), BackendApiError };
});

// eslint-disable-next-line import/first
import { FichaDiagnostico } from '@/components/diagnostico/FichaDiagnostico';
// eslint-disable-next-line import/first
import { FilaDiagnostico } from '@/components/diagnostico/FilaDiagnostico';
// eslint-disable-next-line import/first
import { BackendApiError } from '../services/backendApi';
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
    expect(screen.getByText(/Cámara de la Raspberry · /)).toBeTruthy();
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
});
