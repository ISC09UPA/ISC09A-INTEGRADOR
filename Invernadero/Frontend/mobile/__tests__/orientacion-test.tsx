import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react-native';

const mockSolicitarApi = jest.fn<(path: string, init?: RequestInit) => Promise<unknown>>();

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
    encabezadoSesion: () => ({}),
    conSesion: (f: object) => f,
    solicitarApi: (path: string, init?: RequestInit) => mockSolicitarApi(path, init),
    descargarCsvApi: jest.fn(),
    siNoAutorizado: jest.fn(),
    BackendApiError,
  };
});
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'dark' }) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
    useFocusEffect: (efecto: () => void | (() => void)) => useEffect(efecto, [efecto]),
    useLocalSearchParams: () => ({}),
    Link: ({ children }: { children: React.ReactNode }) => children,
    Redirect: () => null,
  };
});
jest.mock('expo-image-picker', () => ({}));

// Tamaño de la ventana: lo que regresa useWindowDimensions (se cambia en cada prueba)
let mockVentana = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockVentana,
}));

// Notch de un celular en horizontal (los lados) o en vertical (arriba); se cambia en cada prueba
let mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
jest.mock('react-native-safe-area-context', () => {
  const real = jest.requireActual<Record<string, unknown>>('react-native-safe-area-context/jest/mock');
  const base = (real.default ?? real) as Record<string, unknown>;
  return { ...base, useSafeAreaInsets: () => mockInsets };
});

/* eslint-disable import/first */
import { TarjetaMetrica } from '@/components/inicio/TarjetaMetrica';
import { ConfiguracionProvider } from '@/context/ConfiguracionContext';
import {
  ANCHO_MAX_CONTENIDO,
  ESPACIO_FINAL_PESTANAS,
  calcularAcomodo,
  estiloContenido,
  tamanoCaptura,
} from '@/hooks/useAcomodo';
import appJson from '../app.json';
import Login from '../src/app/(auth)/login';
import Ajustes from '../src/app/(tabs)/ajustes';
import Camara from '../src/app/(tabs)/camara';
import Inicio from '../src/app/(tabs)/inicio';
import AdminUsuarios from '../src/app/admin/usuarios';
import { useSesion } from '../store/useSesionStore';
/* eslint-enable import/first */

type Medida = { nombre: string; ancho: number; alto: number; insets: typeof mockInsets };
const VERTICAL: Medida = { nombre: 'vertical 390x844', ancho: 390, alto: 844, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const HORIZONTAL: Medida = { nombre: 'horizontal 844x390', ancho: 844, alto: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 } };

function fijarPantalla(m: Medida) {
  mockInsets = m.insets;
  mockVentana = { width: m.ancho, height: m.alto, scale: 3, fontScale: 1 };
}

function conConsultas(ui: React.ReactElement) {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return (
    <QueryClientProvider client={cliente}>
      <ConfiguracionProvider>{ui}</ConfiguracionProvider>
    </QueryClientProvider>
  );
}

const USUARIOS = [
  { id: 1, nombre: 'Administrador', email: 'admin@ejemplo.com', rol: 'admin', activo: true, recibirAlertas: true },
  { id: 2, nombre: 'Operadora con un nombre bastante largo', email: 'operadora.con.correo.largo@ejemplo.com', rol: 'operador', activo: true, recibirAlertas: false },
  { id: 3, nombre: 'Visitante', email: 'visitante@ejemplo.com', rol: 'visitante', activo: true, recibirAlertas: false },
];

describe('acomodo según el ancho', () => {
  it('la app gira: orientation "default" en app.json', () => {
    expect(appJson.expo.orientation).toBe('default');
  });

  it('celular en vertical: una columna', () => {
    const a = calcularAcomodo(390, 844, VERTICAL.insets);
    expect(a).toMatchObject({ horizontal: false, columnas: 1, margenIzquierdo: 16, margenDerecho: 16 });
  });

  it('celular en horizontal: dos columnas y el notch fuera del contenido', () => {
    const a = calcularAcomodo(844, 390, HORIZONTAL.insets);
    expect(a).toMatchObject({ horizontal: true, columnas: 2, margenIzquierdo: 63, margenDerecho: 63 });
  });

  it.each([
    [360, 800, 1],
    [768, 1024, 2], // tablet en vertical
    [1024, 768, 2],
    [1366, 1024, 2],
  ])('%p x %p → %p columna(s)', (ancho, alto, columnas) => {
    expect(calcularAcomodo(ancho, alto).columnas).toBe(columnas);
  });

  it('el contenido se centra con ancho máximo y deja espacio al final para el micrófono', () => {
    const a = calcularAcomodo(1366, 1024);
    expect(estiloContenido(a, { abajo: ESPACIO_FINAL_PESTANAS })).toMatchObject({
      width: '100%',
      alignSelf: 'center',
      maxWidth: ANCHO_MAX_CONTENIDO + 32,
      paddingBottom: ESPACIO_FINAL_PESTANAS,
    });
    // La última tarjeta queda arriba del botón del micrófono (sobresale 20 px de la barra)
    expect(ESPACIO_FINAL_PESTANAS).toBeGreaterThanOrEqual(96);
  });

  it.each([
    // [ancho disponible, alto de pantalla, área esperada]
    [358, 844, { ancho: 357, alto: 268 }], // vertical: todo el ancho, 4:3, sin pasarse ni 1 px
    [353, 390, { ancho: 233, alto: 175 }], // horizontal (columna): limitada por el alto, deja ver los botones
    [740, 1024, { ancho: 613, alto: 460 }], // tablet en vertical
  ])('área de captura de Identificar con %p px de ancho y %p de alto', (ancho, alto, esperado) => {
    const t = tamanoCaptura(ancho, alto);
    expect(t).toEqual(esperado);
    expect(t.ancho).toBeLessThanOrEqual(ancho);
    expect(t.alto).toBeLessThanOrEqual(alto * 0.45);
  });
});

describe('tarjeta de Humedad', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('"Óptimo para…" va debajo del valor, en la misma columna que se ajusta (ya no se sale a la derecha)', async () => {
    fijarPantalla(VERTICAL);
    await render(
      <TarjetaMetrica
        icono="water-drop"
        colorIcono="#000"
        fondoIcono="#fff"
        etiqueta="Humedad Sustrato"
        valor="0%"
        detalle="Óptimo para Lavanda: 20% - 40%"
      />,
    );
    const valor = screen.getByText('0%');
    const detalle = screen.getByText('Óptimo para Lavanda: 20% - 40%');
    expect(detalle.parent).toBe(valor.parent);
    expect(valor.parent?.props.style).toMatchObject({ flex: 1, minWidth: 0 });
  });
});

describe.each([VERTICAL, HORIZONTAL])('pantallas en $nombre', (medida) => {
  const enDosColumnas = medida === HORIZONTAL;

  beforeEach(() => {
    fijarPantalla(medida);
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockImplementation(async (ruta) => {
      if (ruta.startsWith('/api/Usuarios')) return USUARIOS;
      if (ruta.startsWith('/api/Lecturas') || ruta.startsWith('/api/Riegos') || ruta.startsWith('/api/Diagnosticos')) return [];
      if (ruta.includes('riegos-manuales-hoy')) return { maximo: 2, hechos: 0, quedan: 2 };
      throw new Error('sin datos en la prueba');
    });
    useSesion.setState({ usuario: { id: '1', nombre: 'Administrador', email: 'admin@ejemplo.com', rol: 'admin' } });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('Inicio', async () => {
    await render(conConsultas(<Inicio />));
    expect(await screen.findByText('Humedad Sustrato')).toBeTruthy();
    expect(screen.getByText('Telemetría')).toBeTruthy();
    expect(screen.queryByTestId('dos-columnas') !== null).toBe(enDosColumnas);
  });

  it('Cámara', async () => {
    await render(conConsultas(<Camara />));
    expect(screen.getByText('Control manual remoto')).toBeTruthy();
    expect(await screen.findByText('Regar 180 mL · quedan 2')).toBeTruthy();
    expect(screen.queryByTestId('dos-columnas') !== null).toBe(enDosColumnas);
  });

  it('Cámara → Identificar: la barra (Galería, tomar foto, Flash) va completa debajo de la foto', async () => {
    await render(conConsultas(<Camara />));
    await fireEvent.press(screen.getByText('Identificar'));
    const barra = screen.getByTestId('barra-captura');
    // Al medir la columna aparece el área con su tamaño; la barra nunca queda encima (ni se corta con ella)
    await fireEvent(screen.getByTestId('contenedor-captura'), 'layout', {
      nativeEvent: { layout: { width: 353, height: 0, x: 0, y: 0 } },
    });
    const area = screen.getByTestId('area-captura');
    const { ancho, alto } = tamanoCaptura(353, medida.alto);
    expect(area.props.style).toMatchObject({ width: ancho, height: alto });
    expect(within(area).queryByLabelText('Abrir cámara y capturar fotografía')).toBeNull();
    expect(within(barra).getByLabelText('Abrir cámara y capturar fotografía')).toBeTruthy();
    expect(within(barra).getByLabelText('Elegir de la galería')).toBeTruthy();
    expect(within(barra).getByText('Flash')).toBeTruthy();
  });

  it('Ajustes', async () => {
    await render(conConsultas(<Ajustes />));
    expect(screen.getByText('Ajustes del riego')).toBeTruthy();
    expect(screen.getByText('Lámpara automática')).toBeTruthy();
    expect(screen.queryByTestId('dos-columnas') !== null).toBe(enDosColumnas);
  });

  it('Gestión de usuarios: "Añadir" y eliminar del mismo alto que los roles', async () => {
    await render(conConsultas(<AdminUsuarios />));
    expect(await screen.findByText('Gestión de Usuarios')).toBeTruthy();
    expect(screen.getByLabelText('Añadir usuario')).toBeTruthy();
    expect(screen.getByText('operadora.con.correo.largo@ejemplo.com')).toBeTruthy();
    expect(screen.getAllByLabelText(/^Eliminar usuario /)).toHaveLength(2);
  });

  it('Login', async () => {
    useSesion.setState({ usuario: null });
    await render(<Login />);
    expect(screen.getByText('Crear cuenta')).toBeTruthy();
  });
});
