import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { CampoContrasena } from '@/components/auth/CampoContrasena';

jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

describe('CampoContrasena', () => {
  it('el ojito muestra y oculta la contraseña', async () => {
    await render(<CampoContrasena etiqueta="Contraseña" valor="secreta123" onCambiar={() => undefined} />);
    const campo = screen.getByLabelText('Contraseña');
    expect(campo.props.secureTextEntry).toBe(true);

    await fireEvent.press(screen.getByLabelText('Mostrar contraseña'));
    expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(false);

    await fireEvent.press(screen.getByLabelText('Ocultar contraseña'));
    expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(true);
  });

  it('respeta placeholder, maxLength, autoComplete y muestra el error', async () => {
    await render(
      <CampoContrasena
        etiqueta="Confirmar contraseña"
        valor=""
        onCambiar={() => undefined}
        placeholder="Repite la contraseña"
        maxLength={128}
        autoComplete="new-password"
        error="Las contraseñas no coinciden."
      />,
    );
    const campo = screen.getByLabelText('Confirmar contraseña');
    expect(campo.props.placeholder).toBe('Repite la contraseña');
    expect(campo.props.maxLength).toBe(128);
    expect(campo.props.autoComplete).toBe('new-password');
    expect(screen.getByText('Las contraseñas no coinciden.')).toBeTruthy();
  });

  it('sin etiqueta (modal de admin) usa accessibilityLabel', async () => {
    await render(
      <CampoContrasena valor="" onCambiar={() => undefined} accessibilityLabel="Contraseña inicial del usuario" variante="borde" />,
    );
    expect(screen.getByLabelText('Contraseña inicial del usuario')).toBeTruthy();
  });
});
