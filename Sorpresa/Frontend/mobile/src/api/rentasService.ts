import client from './client';
import type { CrearRentaRequest, Renta } from '@/types';

export function crearRenta(datos: CrearRentaRequest): Promise<Renta> {
  return client.post<Renta>('/api/rentas', datos).then((r) => r.data);
}

export function listarMisRentas(): Promise<Renta[]> {
  return client.get<Renta[]>('/api/rentas/mis-rentas').then((r) => r.data);
}

export function listarActivas(): Promise<Renta[]> {
  return client.get<Renta[]>('/api/rentas/activas').then((r) => r.data);
}

export function obtenerRenta(id: number): Promise<Renta> {
  return client.get<Renta>(`/api/rentas/${id}`).then((r) => r.data);
}
