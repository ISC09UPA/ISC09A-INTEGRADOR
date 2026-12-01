import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Rol, Usuario } from '../types';
import { BackendApiError, backendApiEnabled, fijarTokenSesion, solicitarApi } from './backendApi';

// Autenticación real: POST /api/Auth/login devuelve un JWT (12 h) que se guarda en SecureStore
// y viaja en cada petición. El rol (admin/operador) sale del propio token.

const CLAVE_SESION = 'riegosmart.sesion';

interface SesionGuardada {
  token: string;
  expiraEn: string;
}

interface RespuestaLogin {
  token: string;
  expiraEn: string;
}

/** Datos del JWT (claims que pone la API). */
interface DatosToken {
  sub: string;
  email: string;
  name: string;
  role: Rol;
  exp: number;
}

/** Decodifica el payload del JWT (sin verificar la firma: eso lo hace la API). */
function leerToken(token: string): DatosToken | null {
  try {
    const parte = token.split('.')[1];
    const base64 = parte.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parte.length / 4) * 4, '=');
    const json = decodeURIComponent(
      Array.from(atob(base64), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''),
    );
    return JSON.parse(json) as DatosToken;
  } catch {
    return null;
  }
}

/** Usuario a partir del token; null si está vencido o es inválido. */
function usuarioDeToken(token: string): Usuario | null {
  const datos = leerToken(token);
  if (!datos || datos.exp * 1000 <= Date.now()) return null;
  return {
    id: datos.sub,
    nombre: datos.name,
    email: datos.email,
    rol: datos.role === 'admin' ? 'admin' : 'operador',
  };
}

async function guardarSesion(sesion: SesionGuardada): Promise<void> {
  const valor = JSON.stringify(sesion);
  if (Platform.OS === 'web') await AsyncStorage.setItem(CLAVE_SESION, valor);
  else await SecureStore.setItemAsync(CLAVE_SESION, valor);
}

async function obtenerSesion(): Promise<SesionGuardada | null> {
  const bruto =
    Platform.OS === 'web'
      ? await AsyncStorage.getItem(CLAVE_SESION)
      : await SecureStore.getItemAsync(CLAVE_SESION);
  if (!bruto) return null;
  try {
    const sesion = JSON.parse(bruto) as Partial<SesionGuardada>;
    return typeof sesion.token === 'string' ? (sesion as SesionGuardada) : null; // sesiones viejas (mock) no sirven
  } catch {
    return null;
  }
}

async function eliminarSesion(): Promise<void> {
  if (Platform.OS === 'web') await AsyncStorage.removeItem(CLAVE_SESION);
  else await SecureStore.deleteItemAsync(CLAVE_SESION);
}

export async function iniciarSesion(email: string, contrasena: string): Promise<Usuario> {
  if (!backendApiEnabled) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para iniciar sesión.');
  }
  let respuesta: RespuestaLogin;
  try {
    respuesta = await solicitarApi<RespuestaLogin>('/api/Auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim(), password: contrasena }),
    });
  } catch (e) {
    if (e instanceof BackendApiError && (e.status === 401 || e.status === 400)) {
      throw new Error('Correo o contraseña incorrectos.');
    }
    throw e;
  }

  const usuario = usuarioDeToken(respuesta.token);
  if (!usuario) throw new Error('La API devolvió un token inválido.');
  fijarTokenSesion(respuesta.token);
  await guardarSesion({ token: respuesta.token, expiraEn: respuesta.expiraEn });
  return usuario;
}

/** Las cuentas las crea un admin desde "Gestión de usuarios". */
export async function registrar(_nombre: string, _email: string, _contrasena: string): Promise<Usuario> {
  throw new Error('Las cuentas las crea un administrador. Pídele que te dé de alta.');
}

/**
 * Restaura la sesión guardada si el token no ha vencido. Si hay red, confirma con /api/Auth/yo
 * que la cuenta siga activa; sin red se usa el token guardado.
 */
export async function usuarioActual(): Promise<Usuario | null> {
  try {
    const sesion = await obtenerSesion();
    const usuario = sesion ? usuarioDeToken(sesion.token) : null;
    if (!sesion || !usuario) {
      await eliminarSesion();
      return null;
    }
    fijarTokenSesion(sesion.token);
    try {
      await solicitarApi('/api/Auth/yo');
    } catch (e) {
      if (e instanceof BackendApiError && e.status === 401) {
        fijarTokenSesion(null);
        await eliminarSesion();
        return null;
      }
    }
    return usuario;
  } catch {
    return null;
  }
}

export async function cerrarSesion(): Promise<void> {
  fijarTokenSesion(null);
  await eliminarSesion();
}
