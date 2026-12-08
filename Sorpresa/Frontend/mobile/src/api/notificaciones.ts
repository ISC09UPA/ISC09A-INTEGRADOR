import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { isRunningInExpoGo } from 'expo';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { guardarPushToken } from '@/api/authService';

/**
 * Notificaciones push (Expo Push). El backend las envía cuando:
 * - el locker se abrió / rechazó / expiró la orden,
 * - la renta está por vencer, venció o se finalizó.
 * Solo funciona en dispositivo físico con un build que tenga projectId de EAS;
 * en web, emulador o Expo Go sin projectId se omite sin error.
 */

// Expo Go (SDK 53+) ya no admite push remoto: se omite para no generar errores.
const esNativo = (Platform.OS === 'ios' || Platform.OS === 'android') && !isRunningInExpoGo();

if (esNativo) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function projectIdEas(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;
}

let ultimoTokenEnviado: string | null = null;

/** Pide permiso, obtiene el ExponentPushToken y lo registra en el backend. Nunca lanza. */
export async function registrarPush(): Promise<string | null> {
  if (!esNativo || !Device.isDevice) return null;

  const projectId = projectIdEas();
  if (!projectId) {
    console.info('[push] Sin projectId de EAS: ejecuta "eas init" para habilitar notificaciones.');
    return null;
  }

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'LockerSmart',
        importance: AndroidImportance.HIGH,
      });
    }

    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== 'granted') return null;

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    if (token && token !== ultimoTokenEnviado) {
      await guardarPushToken(token);
      ultimoTokenEnviado = token;
    }
    return token;
  } catch (e) {
    console.warn('[push] No se pudo registrar el dispositivo', e);
    return null;
  }
}

/** Al cerrar sesión: el backend deja de enviar avisos a este dispositivo. */
export async function quitarPush(): Promise<void> {
  ultimoTokenEnviado = null;
  await guardarPushToken(null).catch(() => undefined);
}

/** Al tocar una notificación con rentaId, abre el detalle de esa renta. */
export function useToqueNotificacion() {
  const router = useRouter();
  useEffect(() => {
    if (!esNativo) return;
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const datos = r.notification.request.content.data as { rentaId?: number | string } | undefined;
      const id = datos?.rentaId;
      if (id !== undefined && id !== null && String(id) !== '') {
        router.push({ pathname: '/rentas/[id]', params: { id: String(id) } });
      }
    });
    return () => sub.remove();
  }, [router]);
}
