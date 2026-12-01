import type { Rol, Usuario } from '../types';
import { solicitarApi } from './backendApi';

// Gestión de usuarios (solo admin): /api/Usuarios. La API responde 403 si el rol no es admin.

interface UsuarioApi {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
}

function aUsuario(u: UsuarioApi): Usuario {
  return { id: String(u.id), nombre: u.nombre, email: u.email, rol: u.rol };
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
