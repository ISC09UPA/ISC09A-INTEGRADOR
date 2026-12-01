import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { SesionDto } from '@/types/cruce';

/**
 * Guarda la sesion para no pedir el login cada vez que se abre la app.
 * En el celular va cifrada (Keychain en iOS, Keystore en Android) con
 * expo-secure-store; en el navegador, en localStorage.
 */
const CLAVE = 'viaclara.sesion';

export async function leerSesion(): Promise<SesionDto | null> {
  try {
    const texto = Platform.OS === 'web' ? globalThis.localStorage?.getItem(CLAVE) : await SecureStore.getItemAsync(CLAVE);
    if (!texto) return null;
    const sesion = JSON.parse(texto) as SesionDto;
    // vencida: mejor pedir login que mostrar todo con error 401
    return new Date(sesion.expiraEn).getTime() > Date.now() ? sesion : null;
  } catch {
    return null;
  }
}

export async function guardarSesion(sesion: SesionDto | null): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (sesion) globalThis.localStorage?.setItem(CLAVE, JSON.stringify(sesion));
      else globalThis.localStorage?.removeItem(CLAVE);
      return;
    }
    if (sesion) await SecureStore.setItemAsync(CLAVE, JSON.stringify(sesion));
    else await SecureStore.deleteItemAsync(CLAVE);
  } catch {
    // sin almacenamiento la app sigue funcionando; solo pedira login al reabrir
  }
}
