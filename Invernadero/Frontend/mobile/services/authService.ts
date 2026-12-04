import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Rol, Usuario } from '../types';
import { normalizarRol } from '../utils/permisos';
import { BackendApiError, backendApiEnabled, fijarTokenSesion, solicitarApi } from './backendApi';

// Autenticación real: POST /api/Auth/login (o /api/Auth/verificar tras el registro) devuelve un JWT (12 h) que se guarda en SecureStore
// y viaja en cada petición. El rol (admin/operador/visitante) sale del propio token.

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
    rol: normalizarRol(datos.role),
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

/** Guarda el JWT de /login o /registro y devuelve el usuario que trae. */
async function abrirSesion(respuesta: RespuestaLogin): Promise<Usuario> {
  const usuario = usuarioDeToken(respuesta.token);
  if (!usuario) throw new Error('La API devolvió un token inválido.');
  fijarTokenSesion(respuesta.token);
  await guardarSesion({ token: respuesta.token, expiraEn: respuesta.expiraEn });
  return usuario;
}

/** Respuesta de /registro y /reenviar-codigo: la cuenta espera el código de 6 dígitos. */
export interface RegistroPendiente {
  email: string;
  codigoExpiraEn: string;
  reenviarEnSegundos: number;
  mensaje: string;
}

/** Login con la contraseña correcta pero el correo sin verificar (la API responde 403). */
export class CorreoNoVerificadoError extends Error {
  constructor(public readonly email: string) {
    super('Verifica tu correo: escribe el código de 6 dígitos que te enviamos.');
    this.name = 'CorreoNoVerificadoError';
  }
}

/** Hay que esperar para pedir otro código (la API responde 429). */
export class EsperaReenvioError extends Error {
  constructor(
    message: string,
    public readonly segundos: number,
  ) {
    super(message);
    this.name = 'EsperaReenvioError';
  }
}

function segundosDeEspera(e: BackendApiError): number {
  const valor = e.datos?.reenviarEnSegundos;
  return typeof valor === 'number' && valor > 0 ? Math.ceil(valor) : 60;
}

const MENSAJE_SIN_CONEXION = 'No se pudo conectar con el servidor. Revisa tu conexión a internet e inténtalo de nuevo.';
const MENSAJE_DEMASIADOS_INTENTOS = 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.';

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
    if (e instanceof BackendApiError && e.status === 403 && e.datos?.codigo === 'correo_no_verificado') {
      const correo = typeof e.datos.email === 'string' ? e.datos.email : email.trim().toLowerCase();
      throw new CorreoNoVerificadoError(correo);
    }
    if (e instanceof BackendApiError && e.status === 429) throw new Error(MENSAJE_DEMASIADOS_INTENTOS);
    if (e instanceof BackendApiError && e.status === undefined) throw new Error(MENSAJE_SIN_CONEXION);
    throw e;
  }
  return abrirSesion(respuesta);
}

/**
 * Crea la cuenta (siempre como visitante: un admin le sube el rol) con POST /api/Auth/registro. No inicia sesión:
 * la API manda un código de 6 dígitos al correo y la sesión se abre con verificarCorreo().
 */
export async function registrar(nombre: string, email: string, contrasena: string): Promise<RegistroPendiente> {
  if (!backendApiEnabled) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para crear tu cuenta.');
  }
  try {
    return await solicitarApi<RegistroPendiente>('/api/Auth/registro', {
      method: 'POST',
      body: JSON.stringify({ nombre: nombre.trim(), email: email.trim(), password: contrasena }),
    });
  } catch (e) {
    if (!(e instanceof BackendApiError)) throw e;
    switch (e.status) {
      case 409:
        throw new Error('Este correo ya está registrado. Inicia sesión o usa otro correo.');
      case 400:
        // La API dice qué campo falló (p. ej. contraseña de las más usadas); si no, el aviso general
        throw new Error(
          e.datos?.errors ? e.message : 'Revisa tus datos: nombre obligatorio, correo válido y contraseña de 8 a 128 caracteres.',
        );
      case 429:
        throw new EsperaReenvioError(
          e.datos?.reenviarEnSegundos ? `Espera ${segundosDeEspera(e)} segundos para volver a intentarlo.` : MENSAJE_DEMASIADOS_INTENTOS,
          segundosDeEspera(e),
        );
      case 503:
        throw new Error('No pudimos enviarte el correo con el código. Inténtalo de nuevo en unos minutos.');
      case undefined:
        throw new Error(MENSAJE_SIN_CONEXION);
      default:
        throw new Error('No se pudo crear la cuenta. Inténtalo de nuevo en unos minutos.');
    }
  }
}

/** POST /api/Auth/verificar: con el código correcto la cuenta queda verificada y con sesión iniciada. */
export async function verificarCorreo(email: string, codigo: string): Promise<Usuario> {
  if (!backendApiEnabled) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para verificar tu correo.');
  }
  let respuesta: RespuestaLogin;
  try {
    respuesta = await solicitarApi<RespuestaLogin>('/api/Auth/verificar', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim(), codigo }),
    });
  } catch (e) {
    if (!(e instanceof BackendApiError)) throw e;
    switch (e.status) {
      case 400:
        // "Código incorrecto. Te quedan N intentos.", "El código venció. Pide uno nuevo.", etc.
        throw new Error(typeof e.datos?.detail === 'string' ? e.datos.detail : 'El código es incorrecto o ya venció.');
      case 409:
        throw new Error('Tu correo ya está verificado. Inicia sesión.');
      case 429:
        throw new Error(MENSAJE_DEMASIADOS_INTENTOS);
      case undefined:
        throw new Error(MENSAJE_SIN_CONEXION);
      default:
        throw new Error('No se pudo verificar el código. Inténtalo de nuevo.');
    }
  }
  return abrirSesion(respuesta);
}

/** POST /api/Auth/reenviar-codigo (1 por minuto por cuenta). */
export async function reenviarCodigo(email: string): Promise<RegistroPendiente> {
  if (!backendApiEnabled) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para pedir el código.');
  }
  try {
    return await solicitarApi<RegistroPendiente>('/api/Auth/reenviar-codigo', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    });
  } catch (e) {
    if (!(e instanceof BackendApiError)) throw e;
    switch (e.status) {
      case 429: {
        const segundos = segundosDeEspera(e);
        throw new EsperaReenvioError(`Espera ${segundos} segundos para pedir otro código.`, segundos);
      }
      case 409:
        throw new Error('Tu correo ya está verificado. Inicia sesión.');
      case 400:
        throw new Error('No hay un registro pendiente con ese correo. Crea tu cuenta de nuevo.');
      case 503:
        throw new Error('No pudimos enviarte el correo con el código. Inténtalo de nuevo en unos minutos.');
      case undefined:
        throw new Error(MENSAJE_SIN_CONEXION);
      default:
        throw new Error('No se pudo enviar el código. Inténtalo de nuevo.');
    }
  }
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

/** Mensaje del ProblemDetails de la API (detail), o el texto por defecto. */
function detalleApi(e: BackendApiError, porDefecto: string): string {
  if (typeof e.datos?.detail === 'string') return e.datos.detail;
  return e.datos?.errors ? e.message : porDefecto;
}

/**
 * PUT /api/Usuarios/yo/contrasena: pide la actual. La API cierra las demás sesiones y devuelve un token
 * nuevo para este teléfono, que se guarda aquí.
 */
export async function cambiarContrasena(actual: string, nueva: string): Promise<Usuario> {
  let respuesta: RespuestaLogin;
  try {
    respuesta = await solicitarApi<RespuestaLogin>('/api/Usuarios/yo/contrasena', {
      method: 'PUT',
      body: JSON.stringify({ actual, nueva }),
    });
  } catch (e) {
    if (!(e instanceof BackendApiError)) throw e;
    switch (e.status) {
      case 400:
        throw new Error(detalleApi(e, 'Revisa la contraseña actual y que la nueva tenga al menos 8 caracteres.'));
      case 429:
        throw new Error(MENSAJE_DEMASIADOS_INTENTOS);
      case undefined:
        throw new Error(MENSAJE_SIN_CONEXION);
      default:
        throw e;
    }
  }
  return abrirSesion(respuesta);
}

/** POST /api/Auth/olvide-contrasena: la API responde igual exista o no el correo. */
export async function solicitarRecuperacion(email: string): Promise<{ mensaje: string; reenviarEnSegundos: number }> {
  if (!backendApiEnabled) throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para recuperar tu contraseña.');
  try {
    return await solicitarApi('/api/Auth/olvide-contrasena', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    });
  } catch (e) {
    if (!(e instanceof BackendApiError)) throw e;
    switch (e.status) {
      case 400:
        throw new Error('Escribe un correo válido.');
      case 429:
        throw new Error(MENSAJE_DEMASIADOS_INTENTOS);
      case 503:
        throw new Error('No pudimos enviarte el correo con el código. Inténtalo de nuevo en unos minutos.');
      case undefined:
        throw new Error(MENSAJE_SIN_CONEXION);
      default:
        throw new Error('No se pudo enviar el código. Inténtalo de nuevo.');
    }
  }
}

/** POST /api/Auth/restablecer-contrasena: con el código correcto pone la contraseña nueva y abre la sesión. */
export async function restablecerContrasena(email: string, codigo: string, nueva: string): Promise<Usuario> {
  if (!backendApiEnabled) throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para recuperar tu contraseña.');
  let respuesta: RespuestaLogin;
  try {
    respuesta = await solicitarApi<RespuestaLogin>('/api/Auth/restablecer-contrasena', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim(), codigo, nueva }),
    });
  } catch (e) {
    if (!(e instanceof BackendApiError)) throw e;
    switch (e.status) {
      case 400:
        throw new Error(detalleApi(e, 'El código es incorrecto o ya venció.'));
      case 429:
        throw new Error(MENSAJE_DEMASIADOS_INTENTOS);
      case undefined:
        throw new Error(MENSAJE_SIN_CONEXION);
      default:
        throw new Error('No se pudo cambiar la contraseña. Inténtalo de nuevo.');
    }
  }
  return abrirSesion(respuesta);
}

export async function cerrarSesion(): Promise<void> {
  fijarTokenSesion(null);
  await eliminarSesion();
}
