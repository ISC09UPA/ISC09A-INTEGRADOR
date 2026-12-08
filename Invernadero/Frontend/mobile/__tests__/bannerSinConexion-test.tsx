import { describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';

jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

/* eslint-disable import/first */
import { BannerSinConexion, antiguedad } from '@/components/BannerSinConexion';
/* eslint-enable import/first */

const MIN = 60_000;

describe('antigüedad de los datos', () => {
  const ahora = Date.parse('2026-12-05T12:00:00Z');

  it('en minutos, horas o días', () => {
    expect(antiguedad(ahora - 12 * MIN, ahora)).toBe('datos de hace 12 min');
    expect(antiguedad(ahora - 10_000, ahora)).toBe('datos de hace 1 min');
    expect(antiguedad(ahora - 3 * 60 * MIN, ahora)).toBe('datos de hace 3 h');
    expect(antiguedad(ahora - 26 * 60 * MIN, ahora)).toBe('datos de hace 1 día');
    expect(antiguedad(ahora - 3 * 24 * 60 * MIN, ahora)).toBe('datos de hace 3 días');
    expect(antiguedad(null, ahora)).toBe('sin datos guardados');
  });
});

describe('banner', () => {
  function conDatos(hace: number) {
    // gcTime infinito: sin temporizadores pendientes al terminar
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    qc.setQueryData(['dispositivo'], { online: true }, { updatedAt: Date.now() - hace });
    qc.setQueryData(['usuarios'], [], { updatedAt: Date.now() }); // no se guarda: no cuenta
    return qc;
  }

  it('sin red: "Sin conexión · datos de hace X min" con el dato guardado más reciente', async () => {
    await render(
      <QueryClientProvider client={conDatos(5 * MIN)}>
        <BannerSinConexion sinRed pendientes={0} />
      </QueryClientProvider>,
    );
    expect(screen.getByText('Sin conexión · datos de hace 5 min')).toBeTruthy();
  });

  it('sin red y con pendientes los cuenta; con red dice que los está mandando', async () => {
    const qc = conDatos(2 * MIN);
    const { rerender } = await render(
      <QueryClientProvider client={qc}>
        <BannerSinConexion sinRed pendientes={2} />
      </QueryClientProvider>,
    );
    expect(screen.getByText('Sin conexión · datos de hace 2 min · 2 envíos pendientes')).toBeTruthy();

    await rerender(
      <QueryClientProvider client={qc}>
        <BannerSinConexion sinRed={false} pendientes={1} />
      </QueryClientProvider>,
    );
    expect(screen.getByText('Enviando 1 envío pendiente…')).toBeTruthy();
  });
});
