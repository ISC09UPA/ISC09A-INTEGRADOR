import client from './client';
import { adjuntarFoto } from './formData';
import type { AuthResponse, FotoAdjunto, Usuario } from '@/types';

export const login = (email: string, password: string) =>
  client.post<AuthResponse>('/api/auth/login', { email, password }).then((r) => r.data);

export async function registro(
  nombre: string,
  email: string,
  password: string,
  foto: FotoAdjunto | null = null,
): Promise<AuthResponse> {
  const cuerpo = new FormData();
  cuerpo.append('Nombre', nombre.trim());
  cuerpo.append('Email', email.trim());
  cuerpo.append('Password', password);
  if (foto) await adjuntarFoto(cuerpo, 'Foto', foto);

  const respuesta = await client.post<AuthResponse>('/api/auth/registro', cuerpo);
  return respuesta.data;
}

export async function loginConRostro(foto: FotoAdjunto): Promise<AuthResponse> {
  const cuerpo = new FormData();
  await adjuntarFoto(cuerpo, 'Foto', foto);

  const respuesta = await client.post<AuthResponse>('/api/auth/login-rostro', cuerpo);
  return respuesta.data;
}

export const me = () => client.get<Usuario>('/api/auth/me').then((r) => r.data);
