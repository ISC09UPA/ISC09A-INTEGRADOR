import { describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { construirEstadoDispositivo } from '../services/telemetriaMapping';
import { numero, textoInicial, validarHumedad, validarLampara, validarVentilador } from '../utils/ajustesRiego';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
// La pantalla respeta la zona segura (notch a los lados en horizontal)
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockEstado = jest.fn();
jest.mock('@/hooks/useTelemetria', () => ({
  useDispositivo: () => mockEstado(),
  useAplicarAjuste: () => ({ mutateAsync: jest.fn(), isPending: false, error: null }),
}));
let mockRol: 'admin' | 'operador' | 'visitante' = 'admin';
jest.mock('@/hooks/usePermisos', () => ({
  usePermisos: () => ({ rol: mockRol, puedeAjustar: mockRol === 'admin', puedeControlar: mockRol !== 'visitante' }),
}));

// eslint-disable-next-line import/first
import Ajustes from '../src/app/(tabs)/ajustes';

describe('validación (mismos rangos que la API y la Raspberry)', () => {
  it.each([
    [32, 29.5, undefined],
    [50, 30, 'El ventilador debe encender entre 15 y 45 °C.'],
    [30, 5, 'El ventilador debe apagar entre 10 y 44 °C.'],
    [30, 29.5, 'La temperatura de apagado debe ser al menos 1 °C menor que la de encendido.'],
    [Number.NaN, 20, 'El ventilador debe encender entre 15 y 45 °C.'],
  ])('ventilador %p / %p', (on, off, error) => expect(validarVentilador(on, off)).toBe(error));

  it.each([
    [100, 300, undefined],
    [-1, 300, 'La lámpara debe encender entre 0 y 20000 lux.'],
    [100, 60000, 'La lámpara debe apagar entre 10 y 50000 lux.'],
    [100, 120, 'La luz de apagado debe ser al menos 50 lux mayor que la de encendido.'],
  ])('lámpara %p / %p', (on, off, error) => expect(validarLampara(on, off)).toBe(error));

  it('humedad mínima', () => {
    expect(validarHumedad(40)).toBeUndefined();
    expect(validarHumedad(4)).toBe('La humedad mínima debe estar entre 5 y 90 %.');
  });

  it('números con coma o punto; vacío es inválido', () => {
    expect(numero('32,5')).toBe(32.5);
    expect(numero(' 30 ')).toBe(30);
    expect(numero('')).toBeNaN();
    expect(textoInicial(undefined)).toBe('');
    expect(textoInicial(28)).toBe('28');
  });
});

describe('estado de la Raspberry', () => {
  it('trae los ajustes del ventilador y la lámpara', () => {
    const e = construirEstadoDispositivo(
      { ventiladorEncenderC: 31, ventiladorApagarC: 29, lamparaEncenderLux: 100, lamparaApagarLux: 300 },
      undefined,
      Date.now(),
    );
    expect([e.ventiladorEncenderC, e.ventiladorApagarC, e.lamparaEncenderLux, e.lamparaApagarLux]).toEqual([31, 29, 100, 300]);
  });
});

describe('pantalla Ajustes', () => {
  const conectada = {
    data: {
      respondeComandos: true, modoAuto: true, humedadMinima: 35, humedadObjetivo: 60,
      ventiladorEncenderC: 30, ventiladorApagarC: 28, lamparaEncenderLux: 100, lamparaApagarLux: 300,
    },
    isSuccess: true, isError: false, isRefetching: false, refetch: jest.fn(),
  };
  const envolver = (hijo: ReactNode) => (
    <QueryClientProvider client={new QueryClient()}>{hijo}</QueryClientProvider>
  );

  it('admin puede editar y guardar', async () => {
    mockRol = 'admin';
    mockEstado.mockReturnValue(conectada);
    await render(envolver(<Ajustes />));
    expect(screen.getByLabelText('Ventilador automático: Encender a en °C').props.value).toBe('30');
    expect(screen.getAllByText('Guardar en la Raspberry')).toHaveLength(3);
  });

  it.each(['operador', 'visitante'] as const)('%s solo ve los valores', async (rol) => {
    mockRol = rol;
    mockEstado.mockReturnValue(conectada);
    await render(envolver(<Ajustes />));
    expect(screen.queryByText('Guardar en la Raspberry')).toBeNull();
    expect(screen.getByText('30 °C')).toBeTruthy();
    expect(screen.getByText('300 lx')).toBeTruthy();
    expect(screen.getByText(/Solo un administrador puede cambiar estos ajustes/)).toBeTruthy();
  });

  it('sin respuesta de la Raspberry: "—" y no se puede editar', async () => {
    mockRol = 'admin';
    mockEstado.mockReturnValue({ ...conectada, data: { respondeComandos: false, modoAuto: null } });
    await render(envolver(<Ajustes />));
    expect(screen.queryByText('Guardar en la Raspberry')).toBeNull();
    expect(screen.getByText(/La Raspberry no contestó/)).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});
