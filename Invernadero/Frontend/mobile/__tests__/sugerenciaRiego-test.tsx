import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

const mockSolicitarApi = jest.fn<(path: string, init?: RequestInit) => Promise<unknown>>();

jest.mock('../services/backendApi', () => ({
  backendApiEnabled: true,
  solicitarApi: (path: string, init?: RequestInit) => mockSolicitarApi(path, init),
  siNoAutorizado: jest.fn(),
  BackendApiError: class extends Error {},
}));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

/* eslint-disable import/first */
import {
  CLAVE_DESCARTADAS,
  SugerenciaRiegoCard,
  textoSugerencia,
  yaAplicado,
} from '@/components/inicio/SugerenciaRiegoCard';
import { actualizarRed } from '../services/offline/conexion';
import type { RiegoSugerido } from '../services/telemetriaService';
import { useSesion } from '../store/useSesionStore';
import type { Rol } from '../types';
/* eslint-enable import/first */

const BURRITO: RiegoSugerido = { especie: 'Burrito', humedadIdealBaja: 10, humedadIdealAlta: 30, humedadMinima: 15, humedadObjetivo: 30 };
const TEXTO = 'La cámara detectó Burrito (humedad ideal 10–30%). ¿Ajustar el riego a 15% → 30%?';

let sugerencia: RiegoSugerido | undefined;
let umbralPi: { humedadMinima: number; humedadObjetivo: number } | null;

function comandosEnviados() {
  return mockSolicitarApi.mock.calls
    .filter(([ruta, init]) => ruta === '/api/Comandos' && init?.body)
    .map(([, init]) => JSON.parse(String(init!.body)) as Record<string, unknown>)
    .filter((c) => c.accion !== 'estado');
}

function conConsultas(ui: React.ReactElement) {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return <QueryClientProvider client={cliente}>{ui}</QueryClientProvider>;
}

function comoRol(rol: Rol) {
  useSesion.setState({ usuario: { id: '1', nombre: 'Ana', email: 'ana@ejemplo.com', rol } });
}

describe('Tarjeta "Riego según la especie"', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    actualizarRed(true);
    comoRol('operador');
    sugerencia = BURRITO;
    umbralPi = { humedadMinima: 35, humedadObjetivo: 60 };
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockImplementation(async (ruta, init) => {
      if (ruta === '/api/Comandos/riego-sugerido') return sugerencia; // undefined = 204
      if (ruta.startsWith('/api/Lecturas')) return [];
      if (ruta === '/api/Comandos') {
        const { accion } = JSON.parse(String(init?.body));
        if (accion === 'estado') {
          if (!umbralPi) throw new Error('La Raspberry no está conectada');
          return { accion, status: 200, respuesta: { ok: true, ...umbralPi } };
        }
        return { accion, status: 200, respuesta: { ok: true, mensaje: 'Riego automático abajo de 15 % (hasta 30 %)' } };
      }
      throw new Error(`ruta no esperada ${ruta}`);
    });
  });

  it('texto y comparación con el riego actual', () => {
    expect(textoSugerencia(BURRITO)).toBe(TEXTO);
    expect(yaAplicado(BURRITO, { humedadMinima: 35, humedadObjetivo: 60 })).toBe(false);
    expect(yaAplicado(BURRITO, { humedadMinima: 15, humedadObjetivo: 30 })).toBe(true);
    expect(yaAplicado(BURRITO, { humedadMinima: 15 })).toBeNull();
    expect(yaAplicado(BURRITO, undefined)).toBeNull();
  });

  it('operador: "Ajustar riego" manda umbral con mínima y objetivo (y solo al tocarlo)', async () => {
    await render(conConsultas(<SugerenciaRiegoCard />));
    expect(await screen.findByText(TEXTO)).toBeTruthy();
    expect(comandosEnviados()).toEqual([]); // nunca se cambia solo

    await act(async () => {
      fireEvent.press(screen.getByText('Ajustar riego'));
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(comandosEnviados()).toEqual([{ accion: 'umbral', humedadMinima: 15, humedadObjetivo: 30 }]);
    expect(screen.getByText('Riego automático abajo de 15 % (hasta 30 %)')).toBeTruthy();
  });

  it('admin también puede', async () => {
    comoRol('admin');
    await render(conConsultas(<SugerenciaRiegoCard />));
    expect(await screen.findByText('Ajustar riego')).toBeTruthy();
  });

  it('visitante ve la tarjeta sin el botón', async () => {
    comoRol('visitante');
    await render(conConsultas(<SugerenciaRiegoCard />));
    expect(await screen.findByText(TEXTO)).toBeTruthy();
    expect(screen.queryByText('Ajustar riego')).toBeNull();
    expect(screen.getByText('Descartar')).toBeTruthy();
  });

  async function esperar() {
    await act(async () => new Promise((r) => setTimeout(r, 30)));
  }

  it.each([
    ['ya es el riego actual', () => { umbralPi = { humedadMinima: 15, humedadObjetivo: 30 }; }],
    ['no hay sugerencia (204)', () => { sugerencia = undefined; }],
    ['la Raspberry no contesta', () => { umbralPi = null; }],
    ['se descartó antes', async () => { await AsyncStorage.setItem(CLAVE_DESCARTADAS, JSON.stringify(['burrito'])); }],
  ])('no aparece si %s', async (_caso, preparar) => {
    await preparar();
    await render(conConsultas(<SugerenciaRiegoCard />));
    await esperar();
    expect(mockSolicitarApi.mock.calls.some(([ruta]) => ruta === '/api/Comandos/riego-sugerido')).toBe(true);
    expect(screen.queryByText(/La cámara detectó/)).toBeNull();
  });

  it('"Descartar" la oculta y la recuerda para esa especie', async () => {
    await render(conConsultas(<SugerenciaRiegoCard />));
    const descartar = await screen.findByText('Descartar');
    await act(async () => {
      fireEvent.press(descartar);
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(screen.queryByText(TEXTO)).toBeNull();
    expect(JSON.parse((await AsyncStorage.getItem(CLAVE_DESCARTADAS))!)).toEqual(['burrito']);
    expect(comandosEnviados()).toEqual([]);
  });

  it('descartar Burrito no oculta otra especie', async () => {
    await AsyncStorage.setItem(CLAVE_DESCARTADAS, JSON.stringify(['burrito']));
    sugerencia = { especie: 'Lavanda', humedadIdealBaja: 20, humedadIdealAlta: 40, humedadMinima: 25, humedadObjetivo: 40 };
    await render(conConsultas(<SugerenciaRiegoCard />));
    expect(
      await screen.findByText('La cámara detectó Lavanda (humedad ideal 20–40%). ¿Ajustar el riego a 25% → 40%?'),
    ).toBeTruthy();
  });

  it('sin conexión el botón se desactiva y no manda nada', async () => {
    await render(conConsultas(<SugerenciaRiegoCard />));
    await screen.findByText(TEXTO);

    await act(async () => actualizarRed(false));
    await act(async () => {
      fireEvent.press(screen.getByText('Ajustar riego'));
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(screen.getByText(/^Sin conexión/)).toBeTruthy();
    expect(comandosEnviados()).toEqual([]);
  });
});
