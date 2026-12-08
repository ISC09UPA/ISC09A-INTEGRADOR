import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

const mockSolicitarApi = jest.fn<(path: string, init?: RequestInit) => Promise<unknown>>();

jest.mock('../services/backendApi', () => {
  class BackendApiError extends Error {
    status?: number;
    datos?: Record<string, unknown>;
    constructor(message: string, codigo?: number, datos?: Record<string, unknown>) {
      super(message);
      this.status = codigo;
      this.datos = datos;
    }
  }
  return {
    backendApiEnabled: true,
    solicitarApi: (path: string, init?: RequestInit) => mockSolicitarApi(path, init),
    descargarCsvApi: jest.fn(),
    BackendApiError,
  };
});
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

/* eslint-disable import/first */
import { BotonTomarFoto } from '@/components/BotonTomarFoto';
import { REVISAR_DIAGNOSTICO_MS, REVISAR_FOTO_MS } from '@/hooks/useTelemetria';
import { resultadoDeRechazo } from '@/voz/envio';
import { BackendApiError } from '../services/backendApi';
import { MENSAJE_SIN_RED, actualizarRed } from '../services/offline/conexion';
import { tomarFoto } from '../services/telemetriaService';
/* eslint-enable import/first */

let cliente: QueryClient;
function conConsultas(ui: React.ReactElement) {
  // gcTime infinito: sin temporizadores pendientes al terminar la prueba
  cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return <QueryClientProvider client={cliente}>{ui}</QueryClientProvider>;
}

async function tocar(texto: string) {
  await act(async () => {
    fireEvent.press(screen.getByText(texto));
    await new Promise((r) => setTimeout(r, 10));
  });
}

describe('Tomar foto', () => {
  beforeEach(() => {
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockResolvedValue({
      accion: 'tomar_foto',
      status: 200,
      respuesta: { ok: true, mensaje: 'Foto tomada; aparecerá en la app en unos segundos' },
    });
    actualizarRed(true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('manda tomar_foto y muestra lo que contestó la Raspberry', async () => {
    await render(conConsultas(<BotonTomarFoto online sinRed={false} puedeControlar />));

    await tocar('Tomar foto');

    expect(mockSolicitarApi).toHaveBeenCalledTimes(1);
    const [ruta, init] = mockSolicitarApi.mock.calls[0];
    expect(ruta).toBe('/api/Comandos');
    expect(JSON.parse(String(init?.body))).toEqual({ accion: 'tomar_foto' });
    expect(screen.getByText('Foto tomada; aparecerá en la app en unos segundos')).toBeTruthy();
  });

  it('después vuelve a pedir la última foto y su diagnóstico (se suben en segundo plano)', async () => {
    jest.useFakeTimers();
    await render(conConsultas(<BotonTomarFoto online sinRed={false} puedeControlar />));
    const invalidar = jest.spyOn(cliente, 'invalidateQueries');

    await act(async () => {
      fireEvent.press(screen.getByText('Tomar foto'));
      await jest.advanceTimersByTimeAsync(10);
    });
    expect(invalidar).not.toHaveBeenCalled();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(Math.max(...REVISAR_FOTO_MS, ...REVISAR_DIAGNOSTICO_MS));
    });
    const llaves = invalidar.mock.calls.map(([f]) => JSON.stringify(f?.queryKey));
    expect(llaves.filter((k) => k === '["fotoCamara"]')).toHaveLength(REVISAR_FOTO_MS.length);
    // La API analiza la foto: Inicio ("Último diagnóstico"), el historial y el riego según la especie se actualizan
    for (const llave of ['["diagnosticos"]', '["escaneos"]', '["riegoSugerido"]'])
      expect(llaves.filter((k) => k === llave)).toHaveLength(REVISAR_DIAGNOSTICO_MS.length);
  });

  it('las revisiones siguen aunque el botón desaparezca (Inicio, al llegar el diagnóstico)', async () => {
    jest.useFakeTimers();
    await render(conConsultas(<BotonTomarFoto online sinRed={false} puedeControlar />));
    const invalidar = jest.spyOn(cliente, 'invalidateQueries');
    await act(async () => {
      fireEvent.press(screen.getByText('Tomar foto'));
      await jest.advanceTimersByTimeAsync(10);
    });
    // Como en Inicio: el botón se quita en cuanto llega el primer diagnóstico
    await screen.rerender(<QueryClientProvider client={cliente}>{null}</QueryClientProvider>);
    expect(screen.queryByText('Tomar foto')).toBeNull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(Math.max(...REVISAR_DIAGNOSTICO_MS));
    });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['fotoCamara'] });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['diagnosticos'] });
  });

  it('sin conexión del teléfono: desactivado con el mensaje y no se manda (ni se encola)', async () => {
    await render(conConsultas(<BotonTomarFoto online={false} sinRed puedeControlar />));

    await tocar('Tomar foto');

    expect(screen.getByText(`${MENSAJE_SIN_RED}.`)).toBeTruthy();
    expect(mockSolicitarApi).not.toHaveBeenCalled();
  });

  it('con la Raspberry desconectada también se desactiva', async () => {
    await render(conConsultas(<BotonTomarFoto online={false} sinRed={false} puedeControlar />));

    await tocar('Tomar foto');

    expect(screen.getByText('La Raspberry está desconectada: no puede tomar fotos ahora.')).toBeTruthy();
    expect(mockSolicitarApi).not.toHaveBeenCalled();
  });

  it('el visitante no puede', async () => {
    await render(conConsultas(<BotonTomarFoto online sinRed={false} puedeControlar={false} />));

    await tocar('Tomar foto');

    expect(screen.getByText(/para tomar fotos\.$/)).toBeTruthy();
    expect(mockSolicitarApi).not.toHaveBeenCalled();
  });

  it('el límite de 1 por minuto se muestra como error', async () => {
    mockSolicitarApi.mockRejectedValue(
      new BackendApiError('Ya se tomó una foto hace menos de un minuto. Podrás tomar otra en 40 s.', 429),
    );
    await render(conConsultas(<BotonTomarFoto online sinRed={false} puedeControlar />));

    await tocar('Tomar foto');

    expect(screen.getByText('Ya se tomó una foto hace menos de un minuto. Podrás tomar otra en 40 s.')).toBeTruthy();
  });

  it('el servicio tampoco la manda sin red', async () => {
    actualizarRed(false);
    await expect(tomarFoto()).rejects.toThrow(MENSAJE_SIN_RED);
    expect(mockSolicitarApi).not.toHaveBeenCalled();
  });

  it('por voz, el límite de fotos se muestra como orden entendida pero no ejecutada', () => {
    const r = resultadoDeRechazo(
      new BackendApiError('Ya se tomó una foto hace menos de un minuto.', 429, {
        codigo: 'limite_fotos',
        texto: 'toma una foto',
        accion: 'tomar_foto',
      }),
    );
    expect(r).toMatchObject({ accion: 'tomar_foto', entendido: true, ejecutado: false });
  });
});
