import client from './client';
import type { ActividadItem } from '@/types';

/** Historial real; el administrador puede pedir todo el sistema. */
export const listarActividad = (todos = false, cantidad = 50) =>
  client.get<ActividadItem[]>('/api/actividad', { params: { cantidad, todos } }).then((r) => r.data);
