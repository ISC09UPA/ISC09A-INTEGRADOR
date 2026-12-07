import client from './client';
import type { CrearRentaRequest, Renta } from '@/types';

/**
 * Crea una renta. La Idempotency-Key permite reintentar (red inestable o cola sin
 * conexión) sin que el backend cree una renta duplicada.
 */
export function crearRenta(datos: CrearRentaRequest, claveIdempotencia: string): Promise<Renta> {
  return client
    .post<Renta>('/api/rentas', datos, { headers: { 'Idempotency-Key': claveIdempotencia } })
    .then((r) => r.data);
}

export interface Tarifa {
  tarifaPorHora: number;
  moneda: string;
}

/** Precio vigente por hora (lo define el backend en Rentas:TarifaPorHora). */
export const obtenerTarifa = () => client.get<Tarifa>('/api/rentas/tarifa').then((r) => r.data);

export interface PaginaRentas {
  rentas: Renta[];
  total: number;
}

function pagina(ruta: string, numero: number, tamano: number): Promise<PaginaRentas> {
  return client.get<Renta[]>(ruta, { params: { pagina: numero, tamano } }).then((r) => ({
    rentas: r.data,
    total: Number(r.headers['x-total-count'] ?? r.data.length),
  }));
}

export const listarMisRentas = (numero = 1, tamano = 20) => pagina('/api/rentas/mis-rentas', numero, tamano);
export const listarActivas = (numero = 1, tamano = 20) => pagina('/api/rentas/activas', numero, tamano);

/** Cancela una renta que todavía no abrió el locker. */
export const cancelarRenta = (id: number) =>
  client.post<Renta>(`/api/rentas/${id}/cancelar`).then((r) => r.data);

/** Agrega horas; si estaba excedida y el nuevo fin es futuro, vuelve a Activa. */
export const extenderRenta = (id: number, horas: number) =>
  client.post<Renta>(`/api/rentas/${id}/extender`, { horas }).then((r) => r.data);

/** Solo administrador: cierra una renta (p. ej. excedida) tras revisar el locker. */
export const finalizarRentaAdmin = (id: number, nota: string) =>
  client.post<Renta>(`/api/rentas/${id}/finalizar`, { nota }).then((r) => r.data);

export function obtenerRenta(id: number): Promise<Renta> {
  return client.get<Renta>(`/api/rentas/${id}`).then((r) => r.data);
}
