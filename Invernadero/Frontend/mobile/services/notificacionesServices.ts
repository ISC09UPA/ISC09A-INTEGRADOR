import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import type { NotificacionApp, TipoNotificacion } from '../types';
import { backendApiEnabled, solicitarApi } from './backendApi';

// Alertas reales del invernadero (GET /api/Alertas) y registro del teléfono para push
// (POST /api/Dispositivos/push-token). El servidor manda los push con Expo Push API.

type ModuloNotificaciones = typeof import('expo-notifications');

let Notifications: ModuloNotificaciones | null = null;

try {
  Notifications = require('expo-notifications') as ModuloNotificaciones;
} catch (e) {
  console.warn('expo-notifications no disponible en este entorno:', e);
}

/** Preferencias de Opciones que deciden cómo se muestra una alerta con la app abierta. */
export interface PreferenciasAviso {
  notificaciones: boolean;
  sonido: boolean;
  avisosInternos: boolean;
}

let preferencias: PreferenciasAviso = { notificaciones: true, sonido: true, avisosInternos: true };

/** Lo llama ConfiguracionContext al cargar y al cambiar las opciones. */
export function fijarPreferenciasAviso(nuevas: PreferenciasAviso): void {
  preferencias = { ...nuevas };
}

/**
 * Qué hace una alerta que llega con la app abierta:
 * - Notificaciones apagado: nada (además el teléfono se da de baja del push en el servidor).
 * - Avisos dentro de la aplicación: el aviso emergente (banner).
 * - Sonido: si suena.
 */
export function comportamientoAviso(p: PreferenciasAviso) {
  return {
    shouldShowBanner: p.notificaciones && p.avisosInternos,
    shouldShowList: p.notificaciones,
    shouldPlaySound: p.notificaciones && p.sonido,
    shouldSetBadge: false,
  };
}

try {
  Notifications?.setNotificationHandler({
    handleNotification: async () => comportamientoAviso(preferencias),
  });
} catch (e) {
  console.warn('No se pudo configurar el handler de notificaciones:', e);
}

/** Canal de Android que usa el servidor (channelId: "alertas"). */
export const CANAL_ALERTAS = 'alertas';

const INVERNADERO_ID = Number.parseInt(process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1', 10);

export type EstadoPermisos = 'granted' | 'denied' | 'undetermined';

export async function consultarPermisos(): Promise<EstadoPermisos> {
  if (!Notifications) return 'undetermined';

  try {
    const ajustes = await Notifications.getPermissionsAsync();
    if (ajustes.status === 'granted') return 'granted';
    return ajustes.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'undetermined';
  }
}

export async function solicitarPermisos(): Promise<EstadoPermisos> {
  if (!Notifications) return 'undetermined';

  try {
    const ajustes = await Notifications.requestPermissionsAsync();
    return ajustes.status === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'undetermined';
  }
}

export async function inicializarCanal(): Promise<void> {
  if (Platform.OS !== 'android' || !Notifications) return;

  try {
    await Notifications.setNotificationChannelAsync(CANAL_ALERTAS, {
      name: 'Alertas del invernadero',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
    });
  } catch (e) {
    console.warn('No se pudo crear el canal de notificaciones:', e);
  }
}

/** Notificación local inmediata (la usa el simulador de la demo sin backend). */
export async function enviarLocal(
  _tipo: TipoNotificacion,
  titulo: string,
  cuerpo: string,
): Promise<void> {
  try {
    await Notifications?.scheduleNotificationAsync({
      content: { title: titulo, body: cuerpo, sound: true },
      trigger: null,
    });
  } catch (e) {
    console.warn('No se pudo enviar la notificación local:', e);
  }
}

// ── Push ─────────────────────────────────────────────────────────────────

/**
 * El ExpoPushToken registrado se guarda en almacenamiento seguro (no en memoria): así se puede dar de baja
 * al cerrar sesión aunque la app se haya reiniciado, o cuando la sesión se cerró sola por un 401.
 */
const CLAVE_PUSH = 'riegosmart.pushToken';

async function guardarTokenPush(token: string | null): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (token) await AsyncStorage.setItem(CLAVE_PUSH, token);
      else await AsyncStorage.removeItem(CLAVE_PUSH);
    } else if (token) await SecureStore.setItemAsync(CLAVE_PUSH, token);
    else await SecureStore.deleteItemAsync(CLAVE_PUSH);
  } catch (e) {
    console.warn('No se pudo guardar el token de push:', e);
  }
}

/** Token de push que este teléfono registró (null si no hay). */
export async function tokenPushGuardado(): Promise<string | null> {
  try {
    return Platform.OS === 'web' ? await AsyncStorage.getItem(CLAVE_PUSH) : await SecureStore.getItemAsync(CLAVE_PUSH);
  } catch {
    return null;
  }
}

/** projectId de EAS (app.json → extra.eas.projectId, lo escribe `eas init`). */
function projectIdEas(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/**
 * Pide permiso, obtiene el ExpoPushToken y lo registra en la API para recibir las alertas.
 * Devuelve un motivo si no se pudo (no lanza): emulador, sin permiso, sin projectId, sin API.
 */
export async function registrarPush(usuario?: string): Promise<string | null> {
  if (!Notifications || !backendApiEnabled) return 'Push no disponible en este entorno.';
  if (!Device.isDevice) return 'Las notificaciones push solo funcionan en un teléfono físico.';

  const projectId = projectIdEas();
  if (!projectId) return 'Falta extra.eas.projectId en app.json (corre `eas init`).';

  try {
    await inicializarCanal();
    let permiso = await consultarPermisos();
    if (permiso === 'undetermined') permiso = await solicitarPermisos();
    if (permiso !== 'granted') return 'Sin permiso de notificaciones.';

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await solicitarApi<void>('/api/Dispositivos/push-token', {
      method: 'POST',
      body: JSON.stringify({ token, plataforma: Platform.OS, usuario, activo: true }),
    });
    await guardarTokenPush(token);
    return null;
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    console.warn('No se pudo registrar el push:', motivo);
    return motivo;
  }
}

/**
 * El teléfono deja de recibir alertas: al cerrar sesión, al cerrarse sola por un 401 o si al abrir la app la
 * sesión ya no sirve. Usa POST /api/Dispositivos/push-token/baja, que no pide sesión (puede haber vencido).
 * Si no hay red, el token se conserva para intentarlo la próxima vez.
 */
export async function desregistrarPush(): Promise<void> {
  const token = await tokenPushGuardado();
  if (!token || !backendApiEnabled) return;
  try {
    await solicitarApi<void>('/api/Dispositivos/push-token/baja', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
    await guardarTokenPush(null);
  } catch (e) {
    console.warn('No se pudo desregistrar el push:', e);
  }
}

/** Registra o da de baja el push según el switch "Notificaciones". */
export async function sincronizarPush(activas: boolean, usuario?: string): Promise<void> {
  if (!activas) {
    await desregistrarPush();
    return;
  }
  const motivo = await registrarPush(usuario);
  if (motivo) console.info('Push sin registrar:', motivo);
}

/** Se llama cuando llega un push con la app abierta (para refrescar la lista). */
export function alRecibirPush(fn: () => void): () => void {
  if (!Notifications) return () => undefined;
  const suscripcion = Notifications.addNotificationReceivedListener(() => fn());
  return () => suscripcion.remove();
}

// ── Alertas (API) ─────────────────────────────────────────────────────────

interface AlertaApi {
  id: number;
  tipo: string;
  nivel: 'critica' | 'advertencia' | 'info';
  titulo: string;
  mensaje: string;
  fechaHora: string;
  leida: boolean;
}

const TIPOS: TipoNotificacion[] = [
  'deposito_vacio',
  'estres_hidrico',
  'temperatura_alta',
  'enfermedad_detectada',
  'riego_realizado',
  'dispositivo_desconectado',
];

export async function listarNotificaciones(): Promise<NotificacionApp[]> {
  if (!backendApiEnabled) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para ver las alertas.');
  }
  const alertas = await solicitarApi<AlertaApi[]>(`/api/Alertas?invernaderoId=${INVERNADERO_ID}&limite=50`);
  return alertas.map((a) => ({
    id: String(a.id),
    tipo: TIPOS.includes(a.tipo as TipoNotificacion) ? (a.tipo as TipoNotificacion) : 'dispositivo_desconectado',
    titulo: a.titulo,
    cuerpo: a.mensaje,
    fecha: a.fechaHora,
    leida: a.leida,
  }));
}

export async function marcarLeida(id: string): Promise<void> {
  await solicitarApi<void>(`/api/Alertas/${encodeURIComponent(id)}/leida`, { method: 'POST' });
}

export async function marcarTodasLeidas(): Promise<void> {
  await solicitarApi<unknown>(`/api/Alertas/leidas?invernaderoId=${INVERNADERO_ID}`, { method: 'POST' });
}
