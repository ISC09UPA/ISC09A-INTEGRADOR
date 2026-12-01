import Constants from 'expo-constants';

/**
 * A donde se conecta la app.
 *
 * Fase de pruebas: el backend corre en tu PC con `dotnet run` (puerto 5240).
 * No hace falta poner la IP de tu PC: con `npx expo start` la app usa la misma
 * IP desde la que bajo el codigo (la de tu PC), asi que sigue funcionando
 * aunque cambies de red. El celular y la PC deben estar en la MISMA red.
 *
 * Para forzar otra direccion (por ejemplo el backend en la Raspberry o en
 * Azure), crea `Frontend/mobile/.env` con:
 *   EXPO_PUBLIC_API_URL=http://192.168.0.178:5240/api
 * (reinicia `npx expo start -c` despues de crearlo).
 */
const PUERTO_BACKEND = 5240;
const URL_RESPALDO = 'http://192.168.0.178:5240/api';

/** IP de la PC que corre `npx expo start` (ej. "192.168.0.178:8081" -> "192.168.0.178"). */
function ipDeLaPc(): string | null {
  const servidor = Constants.expoConfig?.hostUri ?? Constants.expoGoConfig?.debuggerHost ?? '';
  const ip = servidor.split('/')[0].replace(/:\d+$/, '');
  return ip ? ip : null;
}

const ipPc = ipDeLaPc();
const URL_CONFIGURADA =
  process.env.EXPO_PUBLIC_API_URL ?? (ipPc ? `http://${ipPc}:${PUERTO_BACKEND}/api` : URL_RESPALDO);

/** Si falta "http://" se agrega solo, y se quita una "/" final sobrante. */
export const API_URL = (/^https?:\/\//i.test(URL_CONFIGURADA) ? URL_CONFIGURADA : `http://${URL_CONFIGURADA}`).replace(
  /\/+$/,
  ''
);

/**
 * Cada cuanto se pide el estado del cruce. Es una consulta a tu PC (el backend
 * ya tiene el estado en memoria; no viaja a Azure), asi que puede ser seguido.
 */
export const INTERVALO_ESTADO_MS = 500;

/** Tiempo maximo de espera de cada peticion antes de darla por fallida. */
export const TIEMPO_ESPERA_MS = 5000;

/** Nombre del cruce que se muestra en la app. */
export const NOMBRE_CRUCE = 'Cruce 04';
export const UBICACION_CRUCE = 'Av. Central × Calle 8';
