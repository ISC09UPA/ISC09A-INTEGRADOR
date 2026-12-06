import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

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
import { BotonRegar, textoRegar } from '@/components/BotonRegar';
import {
  INTERVALO_ESTADO_MS,
  INTERVALO_REGANDO_MS,
  REFRESCAR_ESTADO_MS,
  estadoOptimista,
  intervaloEstado,
  useActuador,
  useRegarAhora,
} from '@/hooks/useTelemetria';
import { resultadoDeRechazo } from '@/voz/envio';
import { BackendApiError } from '../services/backendApi';
import { construirEstadoDispositivo } from '../services/telemetriaMapping';
import type { EstadoDispositivo } from '../types';
/* eslint-enable import/first */

const ESTADO: EstadoDispositivo = {
  online: true,
  ultimaSync: '',
  bomba: false,
  riegoEnCurso: false,
  ventilador: false,
  leds: false,
  lamparaAuto: true,
  valvulaLlenado: false,
  ledIndicador: 'verde',
  modoAuto: true,
};

const MENSAJE_LIMITE = 'Ya se regó 2 veces hoy. El siguiente riego manual se puede mañana.';

let cliente: QueryClient;
function conConsultas(ui: React.ReactElement) {
  cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  cliente.setQueryData(['dispositivo'], ESTADO);
  return <QueryClientProvider client={cliente}>{ui}</QueryClientProvider>;
}

function Lampara() {
  const actuador = useActuador();
  return (
    <>
      <Text onPress={() => void actuador.mutateAsync({ tipo: 'lampara', valor: true }).catch(() => undefined)}>
        Encender
      </Text>
      {actuador.error && <Text>{actuador.error.message}</Text>}
    </>
  );
}

function Regar() {
  const regar = useRegarAhora();
  return (
    <>
      <BotonRegar regar={regar} plantaId="principal" operador="Ana" />
      {regar.error && <Text>{regar.error.message}</Text>}
    </>
  );
}

/** Lo que tiene la caché de ['dispositivo'] ahorita. */
const enCache = () => cliente.getQueryData<EstadoDispositivo>(['dispositivo']);

describe('Estado después de un comando', () => {
  beforeEach(() => {
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockResolvedValue({ accion: 'lampara', status: 200, respuesta: { ok: true, mensaje: 'ok' } });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('cada 60 s normalmente; cada 3 s mientras la bomba está encendida o hay riego en curso', () => {
    expect(INTERVALO_ESTADO_MS).toBe(60_000);
    expect(INTERVALO_REGANDO_MS).toBe(3_000);
    expect(intervaloEstado(undefined)).toBe(60_000);
    expect(intervaloEstado(ESTADO)).toBe(60_000);
    expect(intervaloEstado({ ...ESTADO, bomba: true })).toBe(3_000);
    // En la pausa entre pulsos la bomba está apagada, pero el riego sigue
    expect(intervaloEstado({ ...ESTADO, riegoEnCurso: true })).toBe(3_000);
    expect(intervaloEstado({ ...ESTADO, bomba: null, riegoEnCurso: null })).toBe(60_000);
  });

  it('la Raspberry reporta riegoEnCurso (null si no contestó)', () => {
    expect(construirEstadoDispositivo({ bomba: false, riegoEnCurso: true }, undefined, 0).riegoEnCurso).toBe(true);
    expect(construirEstadoDispositivo(null, undefined, 0).riegoEnCurso).toBeNull();
  });

  it('optimista solo para ventilador y lámpara; automático no inventa el relé', () => {
    expect(estadoOptimista(ESTADO, 'ventilador', true)?.ventilador).toBe(true);
    expect(estadoOptimista(ESTADO, 'ventilador', null)).toBe(ESTADO);
    expect(estadoOptimista(ESTADO, 'lampara', true)).toMatchObject({ leds: true, lamparaAuto: false });
    expect(estadoOptimista({ ...ESTADO, leds: true }, 'lampara', null)).toMatchObject({ leds: true, lamparaAuto: true });
    expect(estadoOptimista(ESTADO, 'bomba', true)).toBeNull();
    expect(estadoOptimista(ESTADO, 'emergencia', false)).toBeNull();
  });

  it('lámpara: se ve encendida al momento y el estado se vuelve a pedir a los 2 y 5 s', async () => {
    jest.useFakeTimers();
    let contestar: (v: unknown) => void = () => undefined;
    mockSolicitarApi.mockImplementation(() => new Promise((r) => (contestar = r)));
    await render(conConsultas(<Lampara />));
    const invalidar = jest.spyOn(cliente, 'invalidateQueries');

    await act(async () => {
      fireEvent.press(screen.getByText('Encender'));
      await jest.advanceTimersByTimeAsync(1);
    });
    // Antes de que conteste la Raspberry
    expect(enCache()).toMatchObject({ leds: true, lamparaAuto: false });

    await act(async () => {
      contestar({ accion: 'lampara', status: 200, respuesta: { ok: true } });
      await jest.advanceTimersByTimeAsync(10);
    });
    const alEstado = () => invalidar.mock.calls.filter(([f]) => JSON.stringify(f?.queryKey) === '["dispositivo"]');
    expect(alEstado()).toHaveLength(0);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(REFRESCAR_ESTADO_MS[0]);
    });
    expect(alEstado()).toHaveLength(1);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(REFRESCAR_ESTADO_MS[1] - REFRESCAR_ESTADO_MS[0]);
    });
    expect(alEstado()).toHaveLength(2);
    expect(REFRESCAR_ESTADO_MS).toEqual([2_000, 5_000]);
  });

  it('si la Raspberry rechaza, la lámpara regresa al valor anterior y se muestra el error', async () => {
    mockSolicitarApi.mockRejectedValue(new BackendApiError('La Raspberry no respondió', 503));
    await render(conConsultas(<Lampara />));

    await act(async () => {
      fireEvent.press(screen.getByText('Encender'));
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(enCache()).toEqual(ESTADO);
    expect(screen.getByText('La Raspberry no respondió')).toBeTruthy();
  });

  it('al desmontar se cancelan los temporizadores', async () => {
    jest.useFakeTimers();
    const { unmount } = await render(conConsultas(<Lampara />));
    const invalidar = jest.spyOn(cliente, 'invalidateQueries');

    await act(async () => {
      fireEvent.press(screen.getByText('Encender'));
      await jest.advanceTimersByTimeAsync(10);
    });
    await act(async () => unmount());
    await jest.advanceTimersByTimeAsync(10_000);

    expect(invalidar.mock.calls.filter(([f]) => JSON.stringify(f?.queryKey) === '["dispositivo"]')).toHaveLength(0);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('Límite de riegos manuales por día', () => {
  let quedan: number;
  beforeEach(() => {
    quedan = 1;
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockImplementation(async (ruta) => {
      if (ruta.includes('riegos-manuales-hoy')) return { maximo: 2, hechos: 2 - quedan, quedan };
      if (quedan === 0) throw new BackendApiError(MENSAJE_LIMITE, 409, { codigo: 'limite_riegos_dia' });
      quedan -= 1;
      return { accion: 'regar', status: 200, respuesta: { ok: true } };
    });
  });

  it('texto del botón', () => {
    expect(textoRegar(undefined, false)).toBe('Regar 180 mL');
    expect(textoRegar(1, false)).toBe('Regar 180 mL · quedan 1');
    expect(textoRegar(1, true)).toBe('Aplicando…');
  });

  it('cuenta los que quedan y al llegar al límite muestra el mensaje de la API', async () => {
    await render(conConsultas(<Regar />));

    await act(async () => {
      fireEvent.press(await screen.findByText('Regar 180 mL · quedan 1'));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(await screen.findByText('Regar 180 mL · quedan 0')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText('Regar 180 mL · quedan 0'));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(screen.getByText(MENSAJE_LIMITE)).toBeTruthy();
    expect(mockSolicitarApi.mock.calls.filter(([r]) => r === '/api/Comandos')).toHaveLength(2);
  });

  it('por voz, el límite del día es una orden entendida pero no ejecutada', () => {
    const r = resultadoDeRechazo(
      new BackendApiError(MENSAJE_LIMITE, 409, { codigo: 'limite_riegos_dia', texto: 'riega la planta', accion: 'regar' }),
    );
    expect(r).toMatchObject({ accion: 'regar', entendido: true, ejecutado: false });
  });
});
