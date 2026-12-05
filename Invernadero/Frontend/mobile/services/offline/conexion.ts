import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/** Las órdenes a la Raspberry nunca se encolan: sin red se desactivan con este mensaje. */
export const MENSAJE_SIN_RED = 'Sin conexión: la Raspberry sigue en automático';

let sinRed = false;
const oyentes = new Set<() => void>();
const alVolver = new Set<() => void>();

/** Sin datos todavía (null) se supone que hay red: no se bloquea nada por un estado desconocido. */
export function hayRed(estado: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'>): boolean {
  return estado.isConnected !== false && estado.isInternetReachable !== false;
}

export function estaSinRed(): boolean {
  return sinRed;
}

/** Lo llama NetInfo (y las pruebas). Al volver la red avisa para mandar la cola de pendientes. */
export function actualizarRed(red: boolean): void {
  const volvio = sinRed && red;
  if (sinRed === !red) return;
  sinRed = !red;
  oyentes.forEach((f) => f());
  if (volvio) alVolver.forEach((f) => f());
}

export function alVolverLaRed(fn: () => void): () => void {
  alVolver.add(fn);
  return () => alVolver.delete(fn);
}

/**
 * Escucha NetInfo y se lo pasa a React Query: sin red las consultas no se intentan (se ven los datos guardados)
 * y se reanudan solas al volver.
 */
export function escucharRed(): void {
  onlineManager.setEventListener((fijarEnLinea) =>
    NetInfo.addEventListener((estado) => {
      const red = hayRed(estado);
      actualizarRed(red);
      fijarEnLinea(red);
    }),
  );
}

function suscribir(fn: () => void): () => void {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

/** true si el teléfono no tiene conexión. */
export function useSinRed(): boolean {
  return useSyncExternalStore(suscribir, estaSinRed, estaSinRed);
}
