/** Misma política que el backend (AuthService.ValidarPassword). */
export const AYUDA_PASSWORD = 'Mínimo 8 caracteres, con al menos una letra y un número.';

/** Devuelve el motivo del rechazo o cadena vacía si la contraseña es válida. */
export function validarPassword(password: string): string {
  if (password.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (!/\p{L}/u.test(password) || !/\d/.test(password)) {
    return 'La contraseña debe incluir al menos una letra y un número.';
  }
  return '';
}
