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

/** Emite un token nuevo antes de que venza el actual. */
export const renovar = () => client.post<AuthResponse>('/api/auth/renovar').then((r) => r.data);

export interface CapturaRostroEstado {
  commandId: string;
  estado: string;
  auth?: AuthResponse | null;
  error?: string | null;
}

export const solicitarCapturaRostro = (codigoLocker: string) =>
  client.post<{ commandId: string; estado: string }>(`/api/dispositivos/lockers/${encodeURIComponent(codigoLocker)}/capturar-rostro`).then(r => r.data);

export const consultarCapturaRostro = (commandId: string) =>
  client.get<CapturaRostroEstado>(`/api/dispositivos/capturas/${encodeURIComponent(commandId)}`).then(r => r.data);

export async function loginConRostroCamaraLocker(codigoLocker: string, opts?: { timeoutMs?: number; intervalMs?: number }): Promise<AuthResponse> {
  const timeoutMs = opts?.timeoutMs ?? 45000;
  const intervalMs = opts?.intervalMs ?? 2000;
  const inicio = await solicitarCapturaRostro(codigoLocker);
  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    await new Promise(r => setTimeout(r, intervalMs));
    const estado = await consultarCapturaRostro(inicio.commandId);
    if (estado.estado === 'Completado' && estado.auth) return estado.auth;
    if (estado.estado === 'Error') throw new Error(estado.error || 'No se pudo validar el rostro con la cámara del locker.');
  }
  throw new Error('La cámara del locker no respondió a tiempo. Verifica que el locker esté en línea e inténtalo de nuevo.');
}

export const solicitarRecuperacion = (email: string) =>
  client.post<{ mensaje: string }>('/api/auth/recuperar', { email: email.trim() }).then((r) => r.data);

export const restablecerPassword = (email: string, codigo: string, nuevaPassword: string) =>
  client.post<{ mensaje: string }>('/api/auth/restablecer', { email: email.trim(), codigo: codigo.trim(), nuevaPassword })
    .then((r) => r.data);

export const guardarPushToken = (token: string | null) =>
  client.put('/api/auth/me/push-token', { token }).then(() => undefined);
