import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a), navigate: jest.fn() } }));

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
    urlBaseApi: 'https://api.prueba',
    conSesion: (f: object) => ({ ...f, headers: { Authorization: 'Bearer de-prueba' } }),
    solicitarApi: (ruta: string, init?: RequestInit) => mockSolicitarApi(ruta, init),
    siNoAutorizado: jest.fn(),
    BackendApiError,
  };
});

/* eslint-disable import/first */
import { DiagnosticoCard, PROPORCION_CAMARA } from '@/components/inicio/DiagnosticoCard';
import { tamanoCaptura } from '@/hooks/useAcomodo';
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

let cliente: QueryClient;

function tarjeta() {
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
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

describe('Inicio: foto del último diagnóstico de la cámara', () => {
  beforeEach(() => {
    actualizarRed(true);
    comoRol('visitante');
    mockPush.mockReset();
    camara = { ...BURRITO, tieneFoto: true };
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockImplementation(async (ruta) => {
      // Solo la cámara: sin origen=camara la API daría la foto del teléfono
      if (ruta.startsWith('/api/Diagnosticos/ultimo?') && ruta.includes('origen=camara')) return camara;
      throw new Error(`ruta no esperada ${ruta}`);
    });
  });

  async function medir(ancho: number) {
    await fireEvent(screen.getByTestId('contenedor-foto-diagnostico'), 'layout', {
      nativeEvent: { layout: { width: ancho, height: 0, x: 0, y: 0 } },
    });
  }

  it('arriba de la tarjeta, 16:9, con la sesión y origen y hora encima (una sola vez)', async () => {
    await render(tarjeta());
    expect(await screen.findByText('Burrito · 90%')).toBeTruthy();
    await medir(358);

    const foto = screen.getByLabelText('Foto de Burrito de la cámara del invernadero');
    expect(foto.props.source[0]).toMatchObject({
      uri: 'https://api.prueba/api/Diagnosticos/9/imagen',
      headers: { Authorization: 'Bearer de-prueba' },
    });
    const boton = screen.getByLabelText(/^Ver diagnóstico de Burrito · Cámara del invernadero · /);
    expect(boton.props.style).toMatchObject({ width: 357, height: 201 });
    expect(screen.getAllByText(/^Cámara del invernadero · /)).toHaveLength(1);
  });

  it('al tocarla abre el detalle del diagnóstico', async () => {
    await render(tarjeta());
    await screen.findByText('Burrito · 90%');
    await medir(358);
    await fireEvent.press(screen.getByLabelText(/^Ver diagnóstico de Burrito · Cámara del invernadero · /));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/diagnostico/[id]', params: { id: '9' } });
  });

  it('sin foto no deja el espacio; el origen y la hora van debajo de la especie', async () => {
    camara = BURRITO;
    await render(tarjeta());
    expect(await screen.findByText('Burrito · 90%')).toBeTruthy();
    expect(screen.queryByTestId('contenedor-foto-diagnostico')).toBeNull();
    expect(screen.getByText(/^Cámara del invernadero · /)).toBeTruthy();
  });

  it('si la foto no carga (borrada por antigüedad), se quita el espacio', async () => {
    await render(tarjeta());
    await screen.findByText('Burrito · 90%');
    await medir(358);
    await fireEvent(screen.getByLabelText('Foto de Burrito de la cámara del invernadero'), 'error', {
      nativeEvent: { error: '404' },
    });
    expect(screen.queryByTestId('contenedor-foto-diagnostico')).toBeNull();
    expect(screen.getByText(/^Cámara del invernadero · /)).toBeTruthy();

    // Un corte de red no la esconde para siempre: en la siguiente consulta se vuelve a intentar
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5)); // en la app, un minuto después
      await cliente.refetchQueries({ queryKey: ['diagnosticos', 'ultimo', 'camara'] });
    });
    expect(await screen.findByTestId('contenedor-foto-diagnostico')).toBeTruthy();
  });

  it('antes de medir ya reserva el alto de la foto (la tarjeta no salta)', async () => {
    await render(tarjeta());
    await screen.findByText('Burrito · 90%');
    expect(screen.getByTestId('contenedor-foto-diagnostico').props.style).toMatchObject({ aspectRatio: 16 / 9 });
  });

  it.each([
    ['vertical', 358, 844, { ancho: 357, alto: 201 }],
    ['horizontal', 718, 390, { ancho: 311, alto: 175 }], // no pasa del 45 % del alto: se ve el resto de la tarjeta
  ])('tamaño en %s', (_, ancho, alto, esperado) => {
    const t = tamanoCaptura(ancho, alto, PROPORCION_CAMARA);
    expect(t).toEqual(esperado);
    expect(t.ancho).toBeLessThanOrEqual(ancho);
  });
});
