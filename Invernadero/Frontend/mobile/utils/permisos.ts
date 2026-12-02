import type { Rol } from '../types';

// Matriz de permisos de la app (la misma que aplica la API en Seguridad/Politicas.cs):
// visitante = solo ver (y el comando "estado"); operador = ver + controlar el invernadero y la voz;
// admin = todo + gestión de usuarios. La API es la que decide: esto solo oculta o desactiva botones.

export const ROLES: readonly Rol[] = ['visitante', 'operador', 'admin'];

export const MENSAJE_SIN_PERMISO = 'Pide a un administrador que te dé permisos';

export const ETIQUETA_ROL: Record<Rol, string> = {
  admin: 'Administrador · control total',
  operador: 'Operador · ver y controlar el invernadero',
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

/** Comandos a la Raspberry (regar, ventilador, lámpara, umbral, paro…), voz y mediciones. */
export function puedeControlar(rol: Rol | null | undefined): boolean {
  return rol === 'operador' || rol === 'admin';
}

export function esAdmin(rol: Rol | null | undefined): boolean {
  return rol === 'admin';
}
