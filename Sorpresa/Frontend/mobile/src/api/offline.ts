import { isAxiosError } from 'axios';
import { guardarCache, leerCache } from './almacenLocal';
import { leerConexion } from './conexion';

/** Falla de red o servicio caído temporalmente (no un error de datos). */
export function esErrorDeRed(e: unknown): boolean {
  if (!isAxiosError(e)) return false;
  if (!e.response) return true;
  return [502, 503, 504].includes(e.response.status);
}

export interface Resultado<T> {
  datos: T;
  /** true cuando no hubo conexión y se muestran los últimos datos guardados. */
  desdeCache: boolean;
  guardadoEn: number | null;
}

/**
 * Lee del backend y guarda copia local; si no hay conexión devuelve la última copia.
 * Si tampoco hay copia, propaga el error original.
 */
export async function conCache<T>(nombre: string, cargar: () => Promise<T>): Promise<Resultado<T>> {
  try {
    const datos = await cargar();
    void guardarCache(nombre, datos);
    return { datos, desdeCache: false, guardadoEn: Date.now() };
  } catch (e) {
    if (esErrorDeRed(e) || !leerConexion().enLinea) {
      const copia = await leerCache<T>(nombre);
      if (copia) return { datos: copia.datos, desdeCache: true, guardadoEn: copia.guardadoEn };
    }
    throw e;
  }
}

/** Identificador único para Idempotency-Key. */
export function nuevoId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
