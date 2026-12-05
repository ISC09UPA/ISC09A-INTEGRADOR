import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { Alert, AppState } from 'react-native';
import { borrarConsultas, guardarConsultas, restaurarConsultas } from './cacheConsultas';
import {
  borrarCola,
  configurarAvisosCola,
  descartarDeOtrosUsuarios,
  fijarUsuarioCola,
  procesarCola,
  type TipoPendiente,
} from './cola';
import { alVolverLaRed, escucharRed } from './conexion';

export { MENSAJE_SIN_RED, estaSinRed, useSinRed } from './conexion';
export { MENSAJE_EN_COLA, enviarOEncolar, procesarCola, usePendientes, type Pendiente } from './cola';
export { ultimaActualizacion } from './cacheConsultas';

let qc: QueryClient | null = null;

const ACTUALIZAR: Record<TipoPendiente, QueryKey[]> = {
  medicion: [['mediciones'], ['prediccion']],
  alerta_leida: [['notificaciones']],
  alertas_leidas: [['notificaciones']],
  identificar_foto: [['escaneos'], ['diagnosticos']],
};

const NOMBRE: Record<TipoPendiente, string> = {
  medicion: 'la medición',
  alerta_leida: 'la alerta leída',
  alertas_leidas: 'las alertas leídas',
  identificar_foto: 'la foto para identificar',
};

/** Una vez, al cargar la app: red, guardado de consultas y la cola. */
export function configurarOffline(cliente: QueryClient): void {
  if (qc) return;
  qc = cliente;
  escucharRed();
  guardarConsultas(cliente);
  configurarAvisosCola({
    alEnviar: (tipo) => ACTUALIZAR[tipo].forEach((queryKey) => void cliente.invalidateQueries({ queryKey })),
    alRechazar: (tipo, mensaje) => Alert.alert(`No se pudo enviar ${NOMBRE[tipo]} pendiente`, mensaje),
  });
  alVolverLaRed(() => void procesarCola());
  AppState.addEventListener('change', (estado) => {
    if (estado === 'active') void procesarCola();
  });
}

/** Con sesión (al abrir la app o al entrar): datos guardados de los últimos 7 días y manda lo pendiente. */
export async function abrirSesionOffline(usuarioId: string): Promise<void> {
  fijarUsuarioCola(usuarioId);
  try {
    await descartarDeOtrosUsuarios(usuarioId);
    if (qc) await restaurarConsultas(qc);
  } catch (error) {
    console.warn('No se pudieron restaurar los datos guardados', error);
  }
  void procesarCola();
}

/**
 * Sesión vencida o 401: se borran los datos guardados. La cola se conserva para cuando esa misma persona vuelva a
 * entrar (si entra otra cuenta, se descarta).
 */
export async function olvidarSesionOffline(): Promise<void> {
  fijarUsuarioCola(null);
  qc?.clear();
  await borrarConsultas().catch(() => {});
}

/** Cerrar sesión: se borran los datos guardados y la cola. */
export async function cerrarSesionOffline(): Promise<void> {
  await olvidarSesionOffline();
  await borrarCola().catch(() => {});
}
