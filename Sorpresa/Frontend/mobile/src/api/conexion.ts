import { useSyncExternalStore } from 'react';

/** Estado global de conectividad de la app (REST + WebSocket). */
export type EstadoWs = 'desconectado' | 'conectando' | 'conectado';

export interface EstadoConexion {
  /** El backend respondió a la última petición (o al último ping). */
  enLinea: boolean;
  /** Latencia suavizada de ida y vuelta con el backend, en ms. */
  latenciaMs: number | null;
  ws: EstadoWs;
  /** Operaciones guardadas sin conexión que esperan enviarse. */
  pendientes: number;
}

/** Objetivo de tiempo de respuesta por petición (ms). */
export const OBJETIVO_LATENCIA_MS = 2000;

let estado: EstadoConexion = { enLinea: true, latenciaMs: null, ws: 'desconectado', pendientes: 0 };
const oyentes = new Set<() => void>();
const alReconectar = new Set<() => void>();

export function actualizarConexion(cambios: Partial<EstadoConexion>) {
  const nuevo = { ...estado, ...cambios };
  if ((Object.keys(nuevo) as (keyof EstadoConexion)[]).every((k) => nuevo[k] === estado[k])) return;
  const volvio = !estado.enLinea && nuevo.enLinea;
  estado = nuevo;
  oyentes.forEach((fn) => fn());
  if (volvio) alReconectar.forEach((fn) => fn());
}

export const leerConexion = () => estado;

export function suscribirConexion(fn: () => void) {
  oyentes.add(fn);
  return () => { oyentes.delete(fn); };
}

/** Se ejecuta cada vez que la app pasa de sin conexión a en línea. */
export function alVolverEnLinea(fn: () => void) {
  alReconectar.add(fn);
  return () => { alReconectar.delete(fn); };
}

export function registrarLatencia(ms: number) {
  const previa = estado.latenciaMs;
  actualizarConexion({
    enLinea: true,
    latenciaMs: Math.round(previa === null ? ms : previa * 0.7 + ms * 0.3),
  });
}

export function useConexion(): EstadoConexion {
  return useSyncExternalStore(suscribirConexion, leerConexion, leerConexion);
}
