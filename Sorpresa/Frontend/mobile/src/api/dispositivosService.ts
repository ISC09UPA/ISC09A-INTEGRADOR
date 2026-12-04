import client from './client';
import type { ComandoDispositivo, SolicitudApertura } from '@/types';

/**
 * Solicita la apertura de un locker asociado a una renta.
 * El backend exige un JWT facial con el claim face_verified=true.
 */
export function solicitarApertura(rentaId: number): Promise<SolicitudApertura> {
  return client
    .post<SolicitudApertura>(`/api/dispositivos/rentas/${rentaId}/abrir`)
    .then((r) => r.data);
}

/**
 * Consulta los comandos de apertura asociados a una renta, del más reciente
 * al más antiguo. Permite recuperar un comando pendiente al reabrir la app.
 */
export function listarComandosRenta(
  rentaId: number,
  cantidad = 5,
): Promise<ComandoDispositivo[]> {
  return client
    .get<ComandoDispositivo[]>(`/api/dispositivos/rentas/${rentaId}/comandos`, {
      params: { cantidad },
    })
    .then((r) => r.data);
}

/**
 * Consulta el historial del comando creado por una solicitud de apertura.
 * El estado Ejecutado solo lo asigna el worker al recibir el evento
 * ComandoEjecutado correspondiente desde Raspberry Pi.
 */
export function obtenerComando(commandId: string): Promise<ComandoDispositivo> {
  return client
    .get<ComandoDispositivo>(`/api/dispositivos/comandos/${encodeURIComponent(commandId)}`)
    .then((r) => r.data);
}
