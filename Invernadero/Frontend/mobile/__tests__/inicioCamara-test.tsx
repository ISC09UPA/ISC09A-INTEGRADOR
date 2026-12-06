import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

const mockSolicitarApi = jest.fn<(ruta: string, init?: RequestInit) => Promise<unknown>>();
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
    solicitarApi: (ruta: string, init?: RequestInit) => mockSolicitarApi(ruta, init),
    siNoAutorizado: jest.fn(),
    BackendApiError,
  };
});

/* eslint-disable import/first */
import { DiagnosticoCard } from '@/components/inicio/DiagnosticoCard';
import { BackendApiError } from '../services/backendApi';
import type { DiagnosticoApi } from '../services/escaneosService';
import { actualizarRed } from '../services/offline/conexion';
import { useSesion } from '../store/useSesionStore';
import type { Rol } from '../types';
/* eslint-enable import/first */

const BURRITO: DiagnosticoApi = {
  id: 9,
  fechaHora: new Date().toISOString(),
  especie: 'Burrito',
  probabilidadEspecie: 0.9,
  estado: 'sana',
  nivel: 'ok',
  recomendacion: 'Planta sana.',
  origen: 'camara',
};

/** El historial tiene una Lavanda del teléfono más reciente; /ultimo?origen=camara solo da la cámara. */
let camara: DiagnosticoApi | null;

function tarjeta() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return (
    <QueryClientProvider client={cliente}>
      <DiagnosticoCard />
    </QueryClientProvider>
  );
}

function comoRol(rol: Rol) {
  useSesion.setState({ usuario: { id: '1', nombre: 'Ana', email: 'ana@ejemplo.com', rol } });
}

describe('Inicio: "Último diagnóstico" solo con la planta del invernadero', () => {
  beforeEach(() => {
    actualizarRed(true);
    comoRol('operador');
    camara = BURRITO;
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockImplementation(async (ruta) => {
      if (ruta.startsWith('/api/Diagnosticos/ultimo')) {
        if (!ruta.includes('origen=camara')) return { ...BURRITO, id: 10, especie: 'Lavanda', origen: 'app' };
        if (!camara) throw new BackendApiError('No encontrado', 404);
        return camara;
      }
      if (ruta === '/api/Comandos') return { accion: 'estado', status: 200, respuesta: { ok: true } };
      throw new Error(`ruta no esperada ${ruta}`);
    });
  });

  it('muestra la especie de la cámara, no la última foto del teléfono', async () => {
    await render(tarjeta());
    expect(await screen.findByText('Burrito · 90%')).toBeTruthy();
    expect(screen.getByText(/^Cámara del invernadero · /)).toBeTruthy();
    expect(screen.queryByText(/Lavanda/)).toBeNull();
  });

  it('sin foto de la cámara: lo dice y el operador puede tomar una', async () => {
    camara = null;
    await render(tarjeta());
    expect(await screen.findByText('Todavía no hay foto de la cámara del invernadero.')).toBeTruthy();
    expect(screen.getByText('Tomar foto')).toBeTruthy();
  });

  it('el visitante ve el aviso sin el botón', async () => {
    comoRol('visitante');
    camara = null;
    await render(tarjeta());
    expect(await screen.findByText('Todavía no hay foto de la cámara del invernadero.')).toBeTruthy();
    expect(screen.queryByText('Tomar foto')).toBeNull();
  });
});
