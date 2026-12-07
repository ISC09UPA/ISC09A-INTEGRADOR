import { Platform } from 'react-native';
import { create, isAxiosError, type InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { analizarToken, tokenVencido, type TipoToken } from './token';
import { actualizarConexion, leerConexion, registrarLatencia } from './conexion';

declare module 'axios' {
  interface InternalAxiosRequestConfig {
    /** Medición de latencia y número de reintentos de la petición. */
    metadatos?: { inicio: number; reintentos: number };
  }
}

/** Tiempo máximo por petición. El objetivo es ~2 s; el margen cubre redes móviles lentas. */
const TIEMPO_MAXIMO_MS = 8000;
const MAX_REINTENTOS = 2;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** GET/HEAD siempre se pueden repetir; un POST solo si lleva Idempotency-Key. */
function esReintentable(config: InternalAxiosRequestConfig): boolean {
  const metodo = (config.method ?? 'get').toLowerCase();
  if (metodo === 'get' || metodo === 'head') return true;
  return Boolean(config.headers?.['Idempotency-Key']);
}

const CLAVE_TOKEN_NORMAL = 'token';
const CLAVE_TOKEN_FACIAL = 'token_facial';
let tokenNormalEnMemoria: string | null = null;
let tokenFacialEnMemoria: string | null = null;

/** Backend en Azure App Service. Para el backend local define EXPO_PUBLIC_API_URL=http://10.0.2.2:5106 en .env. */
const URL_AZURE = 'https://locker-backend-n2-hvbkeahdegdbgzd3.centralus-01.azurewebsites.net';
const urlConfigurada = process.env.EXPO_PUBLIC_API_URL || URL_AZURE;

/**
 * En desarrollo (`npx expo start`) con un celular físico, 10.0.2.2/localhost no llegan a la PC.
 * Si la URL configurada es local, se usa la IP de la PC que sirve Metro (hostUri), que es la
 * misma red del celular. Con una URL real (Azure) no se toca nada.
 */
function urlParaDesarrollo(url: string): string {
  if (!__DEV__ || Platform.OS === 'web') return url;
  const local = /^(https?:\/\/)(10\.0\.2\.2|localhost|127\.0\.0\.1)(:\d+)?/i.exec(url);
  const hostMetro = Constants.expoConfig?.hostUri?.split(':')[0];
  if (!local || !hostMetro || hostMetro === 'localhost' || hostMetro === '127.0.0.1') return url;
  return url.replace(local[0], `${local[1]}${hostMetro}${local[3] ?? ''}`);
}

const urlBase = urlParaDesarrollo(urlConfigurada);
const urlLocal = urlConfigurada
  .replace('10.0.2.2', 'localhost')
  .replace('192.168.56.1', 'localhost');
const urlWeb = process.env.EXPO_PUBLIC_API_URL_WEB ?? urlLocal;
export const API_URL = Platform.OS === 'web'
  ? urlWeb
  : Platform.OS === 'ios'
    // Simulador: localhost. iPhone físico con Expo Go: la IP de la PC (misma lógica que Android).
    ? urlParaDesarrollo(urlLocal)
    : urlBase;

export interface MotivoExpiracion {
  tipo: TipoToken;
}

const almacenWeb = () => (typeof window === 'undefined' ? null : window.localStorage);
const esRutaAuth = (url: string) => url.includes('/api/auth/');
const esRutaApertura = (url: string) => /\/api\/dispositivos\/rentas\/[^/]+\/abrir$/.test(url);

type ClaveToken = 'normal' | 'facial';

const CLAVES: Record<ClaveToken, { clave: string; memoria: () => string | null; fijar: (token: string | null) => void }> = {
  normal: {
    clave: CLAVE_TOKEN_NORMAL,
    memoria: () => tokenNormalEnMemoria,
    fijar: (token) => { tokenNormalEnMemoria = token; },
  },
  facial: {
    clave: CLAVE_TOKEN_FACIAL,
    memoria: () => tokenFacialEnMemoria,
    fijar: (token) => { tokenFacialEnMemoria = token; },
  },
};

const guardarEnAlmacen = async (tipo: ClaveToken, token: string) => {
  const { clave, fijar } = CLAVES[tipo];
  if (Platform.OS === 'web') {
    fijar(token);
    try {
      almacenWeb()?.setItem(clave, token);
    } catch {
      fijar(token);
    }
    return;
  }
  await SecureStore.setItemAsync(clave, token);
};

const leerDelAlmacen = async (tipo: ClaveToken): Promise<string | null> => {
  const { clave, memoria, fijar } = CLAVES[tipo];
  if (Platform.OS === 'web') {
    if (memoria()) return memoria();
    try {
      fijar(almacenWeb()?.getItem(clave) ?? null);
    } catch {
      fijar(null);
    }
    return memoria();
  }
  return SecureStore.getItemAsync(clave);
};

const borrarDelAlmacen = async (tipo: ClaveToken) => {
  const { clave, fijar } = CLAVES[tipo];
  if (Platform.OS === 'web') {
    fijar(null);
    try {
      almacenWeb()?.removeItem(clave);
    } catch {
      fijar(null);
    }
    return;
  }
  await SecureStore.deleteItemAsync(clave);
};

export const guardarToken = (token: string) => guardarEnAlmacen('normal', token);
export const leerToken = () => leerDelAlmacen('normal');
export const borrarToken = () => borrarDelAlmacen('normal');

export const guardarTokenFacial = (token: string) => guardarEnAlmacen('facial', token);
export const leerTokenFacial = () => leerDelAlmacen('facial');
export const borrarTokenFacial = () => borrarDelAlmacen('facial');

/** Token de sesión: prioriza el normal y solo usa el facial si no existe sesión normal. */
export const leerTokenSesion = async (): Promise<string | null> => {
  const normal = await leerToken().catch(() => null);
  if (normal) return normal;
  return leerTokenFacial().catch(() => null);
};

export const borrarAmbosTokens = async () => {
  await Promise.all([borrarToken(), borrarTokenFacial()]);
};

let alExpirar: ((motivo: MotivoExpiracion) => void) | null = null;
export const setAlExpirarSesion = (fn: (motivo: MotivoExpiracion) => void) => {
  alExpirar = fn;
};

const client = create({ baseURL: API_URL, timeout: TIEMPO_MAXIMO_MS });

client.interceptors.request.use(async (config) => {
  config.metadatos = { inicio: Date.now(), reintentos: config.metadatos?.reintentos ?? 0 };
  const url = config.url ?? '';
  const apertura = esRutaApertura(url);

  if (apertura) {
    // La apertura usa exclusivamente el token facial; nunca el token normal.
    const tokenFacial = await leerTokenFacial().catch(() => null);
    if (tokenFacial && !tokenVencido(tokenFacial)) {
      config.headers.Authorization = `Bearer ${tokenFacial}`;
    } else if (tokenFacial) {
      await borrarTokenFacial().catch(() => undefined);
    }
    return config;
  }

  const token = await leerTokenSesion().catch(() => null);
  if (!token) return config;

  if (tokenVencido(token)) {
    await borrarAmbosTokens().catch(() => undefined);
    if (!esRutaAuth(url)) alExpirar?.({ tipo: analizarToken(token).tipo });
    return config;
  }

  config.headers.Authorization = `Bearer ${token}`;
  return config;
});

client.interceptors.response.use(
  (r) => {
    if (r.config.metadatos) registrarLatencia(Date.now() - r.config.metadatos.inicio);
    return r;
  },
  async (error) => {
    const url: string = typeof error.config?.url === 'string' ? error.config.url : '';
    const config: InternalAxiosRequestConfig | undefined = error.config;

    if (isAxiosError(error)) {
      const sinRespuesta = !error.response;
      const caido = error.response && [502, 503, 504].includes(error.response.status);
      if (error.response && config?.metadatos) registrarLatencia(Date.now() - config.metadatos.inicio);

      // Reintento con espera creciente (300 ms, 900 ms) solo para fallas transitorias.
      // Si ya se sabe que no hay red, se responde de inmediato (la app usa la caché).
      if (
        config && (sinRespuesta || caido) && error.code !== 'ECONNABORTED' &&
        esReintentable(config) && (config.metadatos?.reintentos ?? 0) < MAX_REINTENTOS &&
        (leerConexion().enLinea || caido)
      ) {
        const intento = (config.metadatos?.reintentos ?? 0) + 1;
        config.metadatos = { inicio: Date.now(), reintentos: intento };
        await espera(intento === 1 ? 300 : 900);
        return client(config);
      }
      // Sin respuesta (no timeout) tras los reintentos = sin red o backend inaccesible.
      if (sinRespuesta && error.code !== 'ECONNABORTED') actualizarConexion({ enLinea: false });
    }

    // Un 401 de autenticación (login/registro/me) se decide en cada pantalla;
    // solo las operaciones protegidas no-apertura cierran la sesión de forma global.
    // La apertura facial puede fallar por token facial inválido sin cerrar la sesión normal.
    if (error.response?.status === 401 && !esRutaAuth(url) && !esRutaApertura(url) && alExpirar) {
      const token = await leerTokenSesion().catch(() => null);
      alExpirar({ tipo: token ? analizarToken(token).tipo : 'normal' });
    }

    return Promise.reject(error);
  },
);

export default client;
