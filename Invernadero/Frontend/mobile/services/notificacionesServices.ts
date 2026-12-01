import Constants from 'expo-constants';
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

try {
  Notifications?.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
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

let tokenRegistrado: string | null = null;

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
    tokenRegistrado = token;
    return null;
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    console.warn('No se pudo registrar el push:', motivo);
    return motivo;
  }
}

/** Al cerrar sesión el teléfono deja de recibir alertas. */
export async function desregistrarPush(): Promise<void> {
  if (!tokenRegistrado || !backendApiEnabled) return;
  try {
    await solicitarApi<void>('/api/Dispositivos/push-token', {
      method: 'POST',
      body: JSON.stringify({ token: tokenRegistrado, plataforma: Platform.OS, activo: false }),
    });
  } catch (e) {
    console.warn('No se pudo desregistrar el push:', e);
  }
  tokenRegistrado = null;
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
