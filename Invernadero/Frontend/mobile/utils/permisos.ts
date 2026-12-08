import type { Rol } from '../types';

// Matriz de permisos de la app (la misma que aplica la API en Seguridad/Politicas.cs):
// visitante = solo ver (y el comando "estado"); operador = ver + regar, detener, ventilador, lámpara, paro de
// emergencia y voz; admin = todo + umbral, modo automático (reanudar después de un paro), ajustes, usuarios y
// bitácora. La API es la que decide: esto solo oculta o desactiva botones.

export const ROLES: readonly Rol[] = ['visitante', 'operador', 'admin'];

export const MENSAJE_SIN_PERMISO = 'Pide a un administrador que te dé permisos';

/** Lo que ve un no-admin después de un paro de emergencia (mismo texto que la API y la Raspberry). */
export const MENSAJE_PARO = 'Detenido por paro de emergencia; un administrador debe reanudar';

export const ETIQUETA_ROL: Record<Rol, string> = {
  admin: 'Administrador · control total',
  operador: 'Operador · ver, regar y paro de emergencia',
  visitante: 'Visitante · solo ver',
};

export const NOMBRE_ROL: Record<Rol, string> = {
  admin: 'Admin',
  operador: 'Operador',
  visitante: 'Visitante',
};

/** Convierte lo que venga en el token a un rol conocido; cualquier otra cosa es visitante (lo más restringido). */
export function normalizarRol(valor: unknown): Rol {
  return valor === 'admin' || valor === 'operador' ? valor : 'visitante';
}

/** Regar, detener, ventilador, lámpara, paro de emergencia, voz y mediciones. */
export function puedeControlar(rol: Rol | null | undefined): boolean {
  return rol === 'operador' || rol === 'admin';
}

export function esAdmin(rol: Rol | null | undefined): boolean {
  return rol === 'admin';
}

/** Umbral, modo automático (incluido reanudar después de un paro) y ajustes del riego: solo admin. */
export function puedeAjustar(rol: Rol | null | undefined): boolean {
  return rol === 'admin';
}
