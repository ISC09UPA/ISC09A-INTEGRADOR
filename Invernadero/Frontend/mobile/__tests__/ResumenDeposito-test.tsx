import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { ResumenDeposito } from '@/components/inicio/ResumenDeposito';

// Tema claro fijo (en la app lo decide NativeWind según el sistema)
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

describe('ResumenDeposito', () => {
  it('sin datos muestra "—" y "Sin riegos registrados" (no 0 % ni una hora inventada)', async () => {
    await render(<ResumenDeposito />);

    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.getByText('Sin riegos registrados')).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.queryByText('Hoy, 08:30 h')).toBeNull();
  });

  it('con datos muestra el nivel, los mL y cuándo fue el riego', async () => {
    await render(
      <ResumenDeposito nivelDeposito={72.4} ultimoRiegoMl={180} ultimoRiegoCuando="02/12/2026 10:15" />,
    );

    expect(screen.getByText('72%')).toBeTruthy();
    expect(screen.getByText('180 mL')).toBeTruthy();
    expect(screen.getByText('02/12/2026 10:15')).toBeTruthy();
  });

  it('un depósito vacío de verdad (0 %) sí se muestra', async () => {
    await render(<ResumenDeposito nivelDeposito={0} />);

    expect(screen.getByText('0%')).toBeTruthy();
  });
});
