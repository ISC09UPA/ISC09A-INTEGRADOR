import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Caché persistente (AsyncStorage; localStorage en web) para usar la app sin conexión.
 * Las claves se separan por usuario para no mezclar datos entre sesiones.
 */
const PREFIJO = 'lockersmart:';
let ambito = 'anonimo';

export function fijarAmbitoCache(usuarioId: number | null) {
  ambito = usuarioId === null ? 'anonimo' : `u${usuarioId}`;
}

const clave = (nombre: string, global = false) => `${PREFIJO}${global ? 'global' : ambito}:${nombre}`;

export interface EntradaCache<T> {
  datos: T;
  guardadoEn: number;
}

export async function guardarCache<T>(nombre: string, datos: T, global = false): Promise<void> {
  try {
    await AsyncStorage.setItem(clave(nombre, global), JSON.stringify({ datos, guardadoEn: Date.now() }));
  } catch {
    // Almacenamiento lleno o no disponible: la app sigue funcionando en línea.
  }
}

export async function leerCache<T>(nombre: string, global = false): Promise<EntradaCache<T> | null> {
  try {
    const texto = await AsyncStorage.getItem(clave(nombre, global));
    return texto ? (JSON.parse(texto) as EntradaCache<T>) : null;
  } catch {
    return null;
  }
}

export async function borrarCache(nombre: string, global = false): Promise<void> {
  try {
    await AsyncStorage.removeItem(clave(nombre, global));
  } catch {
    // sin efecto
  }
}

/** Borra todos los datos guardados de la app (al cerrar sesión). */
export async function limpiarTodo(): Promise<void> {
  try {
    const claves = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIJO));
    if (claves.length) await AsyncStorage.multiRemove(claves);
  } catch {
    // sin efecto
  }
}
