import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

const mockSolicitarApi = jest.fn<(path: string, init?: RequestInit) => Promise<unknown>>();

// API falsa: se revisa qué le manda el botón a /api/Comandos
jest.mock('../services/backendApi', () => ({
  backendApiEnabled: true,
  solicitarApi: (path: string, init?: RequestInit) => mockSolicitarApi(path, init),
  descargarCsvApi: jest.fn(),
  BackendApiError: class extends Error {},
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

import { BotonRegar } from '@/components/BotonRegar';
import { useRegarAhora } from '@/hooks/useTelemetria';
import {
  RIEGO_MANUAL_ML_DEFECTO,
  RIEGO_MANUAL_ML_MAX,
  RIEGO_MANUAL_ML_MIN,
} from '../services/telemetriaService';

function Pantalla({ deshabilitado }: { deshabilitado?: boolean }) {
  const regar = useRegarAhora();
  return <BotonRegar regar={regar} plantaId="principal" operador="Ana" deshabilitado={deshabilitado} />;
}

// gcTime infinito: sin temporizadores pendientes al terminar la prueba
let cliente: QueryClient;
function conConsultas(ui: React.ReactElement) {
  cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return <QueryClientProvider client={cliente}>{ui}</QueryClientProvider>;
}

describe('BotonRegar', () => {
  beforeEach(() => {
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockImplementation(async (ruta) =>
      ruta.includes('riegos-manuales-hoy')
        ? { maximo: 2, hechos: 1, quedan: 1 }
        : { accion: 'regar', status: 200, respuesta: { ok: true } },
    );
  });

  it('el volumen por defecto está dentro de los límites de la Raspberry', () => {
    expect(RIEGO_MANUAL_ML_DEFECTO).toBe(180);
    expect(RIEGO_MANUAL_ML_DEFECTO).toBeGreaterThanOrEqual(RIEGO_MANUAL_ML_MIN);
    expect(RIEGO_MANUAL_ML_DEFECTO).toBeLessThanOrEqual(RIEGO_MANUAL_ML_MAX);
  });

  it('dice "Regar 180 mL" y manda 180 mL (antes mandaba 0 y no regaba)', async () => {
    await render(conConsultas(<Pantalla />));

    // Dentro de act: la mutación termina y avisa a React (con un setTimeout) antes de revisar
    // Dice cuántos riegos manuales quedan hoy
    const boton = await screen.findByText('Regar 180 mL · quedan 1');
    await act(async () => {
      fireEvent.press(boton);
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(cliente.isMutating()).toBe(0);
    const comandos = mockSolicitarApi.mock.calls.filter(([r]) => r === '/api/Comandos');
    expect(comandos).toHaveLength(1);
    const [ruta, init] = comandos[0];
    expect(ruta).toMatch(/\/api\/Comandos/);
    expect(JSON.parse(String(init?.body))).toEqual({ accion: 'regar', volumenMl: 180 });
  });

  it('deshabilitado no manda nada', async () => {
    await render(conConsultas(<Pantalla deshabilitado />));

    fireEvent.press(await screen.findByText('Regar 180 mL · quedan 1'));

    expect(mockSolicitarApi.mock.calls.filter(([r]) => r === '/api/Comandos')).toHaveLength(0);
  });
});
