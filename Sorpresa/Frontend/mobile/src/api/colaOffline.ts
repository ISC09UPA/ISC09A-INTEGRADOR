import { useSyncExternalStore } from 'react';
import { isAxiosError } from 'axios';
import { borrarCache, guardarCache, leerCache } from './almacenLocal';
import { actualizarConexion } from './conexion';
import { esErrorDeRed } from './offline';
import { mensajeError } from './errores';
import type { CrearRentaRequest, Renta } from '@/types';

/**
 * Cola de operaciones hechas sin conexión. Solo admite crear rentas: abrir el locker
 * NUNCA se encola (es una acción física que exige al usuario presente y validado).
 * Cada operación lleva su Idempotency-Key, así un reenvío no duplica la renta.
 */
export interface RentaPendiente {
  id: string;
  datos: CrearRentaRequest;
  creadoEn: number;
  /** Rechazo definitivo del backend (p. ej. sin lockers disponibles). */
  error?: string;
}

const CLAVE = 'cola-rentas';
let cola: RentaPendiente[] = [];
let cargada = false;
let procesando = false;
const oyentes = new Set<() => void>();
const alSincronizar = new Set<(renta: Renta) => void>();

function publicar(nueva: RentaPendiente[]) {
  cola = nueva;
  actualizarConexion({ pendientes: cola.filter((x) => !x.error).length });
  oyentes.forEach((fn) => fn());
  void (cola.length ? guardarCache(CLAVE, cola) : borrarCache(CLAVE));
}

/** Carga la cola guardada del usuario actual (al iniciar sesión / abrir la app). */
export async function cargarCola() {
  const guardada = await leerCache<RentaPendiente[]>(CLAVE);
  cargada = true;
  cola = [];
  publicar(guardada?.datos ?? []);
}

/** Rentas sin enviar (sin rechazo definitivo) del usuario actual. */
export function leerColaPendientes(): number {
  return cola.filter((x) => !x.error).length;
}

export function vaciarColaEnMemoria() {
  cargada = false;
  cola = [];
  actualizarConexion({ pendientes: 0 });
  oyentes.forEach((fn) => fn());
}

export function agregarRentaPendiente(id: string, datos: CrearRentaRequest): RentaPendiente {
  const item: RentaPendiente = { id, datos, creadoEn: Date.now() };
  publicar([...cola, item]);
  return item;
}

export function descartarPendiente(id: string) {
  publicar(cola.filter((x) => x.id !== id));
}

export function alSincronizarRenta(fn: (renta: Renta) => void) {
  alSincronizar.add(fn);
  return () => { alSincronizar.delete(fn); };
}

/** Envía las rentas pendientes en orden. Se detiene en la primera falla de red. */
export async function procesarCola(enviar: (datos: CrearRentaRequest, clave: string) => Promise<Renta>) {
  if (procesando || !cargada) return;
  procesando = true;
  try {
    for (const item of cola.filter((x) => !x.error)) {
      try {
        const renta = await enviar(item.datos, item.id);
        publicar(cola.filter((x) => x.id !== item.id));
        alSincronizar.forEach((fn) => fn(renta));
      } catch (e) {
        if (esErrorDeRed(e)) break;
        const definitivo = isAxiosError(e) && e.response && e.response.status < 500 && e.response.status !== 401;
        if (!definitivo) break;
        publicar(cola.map((x) => (x.id === item.id ? { ...x, error: mensajeError(e) } : x)));
      }
    }
  } finally {
    procesando = false;
  }
}

const leer = () => cola;
const suscribir = (fn: () => void) => {
  oyentes.add(fn);
  return () => { oyentes.delete(fn); };
};

export function useColaRentas(): RentaPendiente[] {
  return useSyncExternalStore(suscribir, leer, leer);
}
