import type { Rol, Usuario } from '../types';
import { normalizarRol } from '../utils/permisos';
import { solicitarApi } from './backendApi';

// Gestión de usuarios (solo admin): /api/Usuarios. La API responde 403 si el rol no es admin.

interface UsuarioApi {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  recibirAlertas: boolean;
}

function aUsuario(u: UsuarioApi): Usuario {
  return { id: String(u.id), nombre: u.nombre, email: u.email, rol: normalizarRol(u.rol) };
}

export async function listarUsuarios(): Promise<Usuario[]> {
  const usuarios = await solicitarApi<UsuarioApi[]>('/api/Usuarios');
  return usuarios.filter((u) => u.activo).map(aUsuario);
}

export async function crearUsuario(
  nombre: string,
  email: string,
  contrasena: string,
  rol: Rol,
): Promise<Usuario> {
  const creado = await solicitarApi<UsuarioApi>('/api/Usuarios', {
    method: 'POST',
    body: JSON.stringify({ nombre, email, password: contrasena, rol }),
  });
  return aUsuario(creado);
}

export async function editarRol(usuarioId: string, rol: Rol): Promise<void> {
  await solicitarApi<UsuarioApi>(`/api/Usuarios/${encodeURIComponent(usuarioId)}`, {
    method: 'PUT',
    body: JSON.stringify({ rol }),
  });
}

export async function eliminarUsuario(usuarioId: string): Promise<void> {
  await solicitarApi<void>(`/api/Usuarios/${encodeURIComponent(usuarioId)}`, { method: 'DELETE' });
}

// Preferencias del usuario de la sesión (cualquier rol).

/** ¿El usuario de la sesión recibe las alertas por correo? (GET /api/Auth/yo) */
export async function obtenerRecibirAlertas(): Promise<boolean> {
  const yo = await solicitarApi<UsuarioApi>('/api/Auth/yo');
  return yo.recibirAlertas;
}

/** Activa o desactiva las alertas por correo del usuario de la sesión. */
export async function cambiarRecibirAlertas(recibirAlertas: boolean): Promise<boolean> {
  const yo = await solicitarApi<UsuarioApi>('/api/Usuarios/yo/alertas', {
    method: 'PUT',
    body: JSON.stringify({ recibirAlertas }),
  });
  return yo.recibirAlertas;
}
