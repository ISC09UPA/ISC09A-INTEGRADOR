import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { obtenerBd } from './bd';

/**
 * Las consultas de lectura se guardan en SQLite para verlas sin conexión (máximo 7 días). Se borran al cerrar
 * sesión o con un 401.
 *
 * Solo se guardan las de esta lista: nunca la lista de usuarios ni la bitácora (datos de otras personas), ni el
 * token de las teselas del mapa. Una consulta nueva no se guarda hasta que se agregue aquí.
 */
const CONSULTAS_GUARDADAS = new Set([
  'backend', // lecturas y último riego de Inicio
  'dispositivo',
  'eventos',
  'historial',
  'mediciones',
  'prediccion',
  'notificaciones',
  'escaneos',
  'diagnosticos',
  'fotoCamara',
  'viveros',
  'yo',
]);

/** Dentro de una consulta guardada, estas no (credenciales de corta vida). */
const EXCLUIDAS: QueryKey[] = [['viveros', 'tokenTeselas']];

export const MAX_EDAD_MS = 7 * 24 * 60 * 60 * 1000;

export function seGuarda(clave: QueryKey): boolean {
  const raiz = clave[0];
  if (typeof raiz !== 'string' || !CONSULTAS_GUARDADAS.has(raiz)) return false;
  return !EXCLUIDAS.some((x) => x.every((parte, i) => clave[i] === parte));
}

/** JSON sin credenciales: si algún dato trae un Authorization, no se escribe en el teléfono. */
export function serializar(datos: unknown): string | undefined {
  return JSON.stringify(datos, (k, v: unknown) => (k.toLowerCase() === 'authorization' ? undefined : v));
}

let restaurando = false;

/** Pone en la caché de React Query lo guardado en los últimos 7 días; borra lo más viejo. */
export async function restaurarConsultas(qc: QueryClient, ahora = Date.now()): Promise<number> {
  const bd = await obtenerBd();
  if (!bd) return 0;
  const limite = ahora - MAX_EDAD_MS;
  await bd.runAsync('DELETE FROM consultas WHERE actualizado < ?', limite);
  const filas = await bd.getAllAsync<{ clave: string; datos: string; actualizado: number }>(
    'SELECT clave, datos, actualizado FROM consultas',
  );
  restaurando = true;
  try {
    for (const f of filas) {
      try {
        const clave = JSON.parse(f.clave) as QueryKey;
        if (!seGuarda(clave)) continue;
        qc.setQueryData(clave, JSON.parse(f.datos), { updatedAt: f.actualizado });
      } catch {
        // Fila ilegible: se ignora
      }
    }
  } finally {
    restaurando = false;
  }
  return filas.length;
}

async function guardar(clave: QueryKey, datos: unknown, actualizado: number): Promise<void> {
  const texto = serializar(datos);
  if (texto === undefined) return;
  const bd = await obtenerBd();
  await bd?.runAsync(
    'INSERT INTO consultas (clave, datos, actualizado) VALUES (?, ?, ?) ' +
      'ON CONFLICT(clave) DO UPDATE SET datos = excluded.datos, actualizado = excluded.actualizado',
    JSON.stringify(clave),
    texto,
    actualizado,
  );
}

/** Cada consulta guardable que llega bien de la API se escribe en SQLite. Devuelve la función para dejar de hacerlo. */
export function guardarConsultas(qc: QueryClient): () => void {
  return qc.getQueryCache().subscribe((evento) => {
    if (restaurando || evento.type !== 'updated' || evento.action.type !== 'success') return;
    const { queryKey, state } = evento.query;
    if (!seGuarda(queryKey) || state.data === undefined) return;
    void guardar(queryKey, state.data, state.dataUpdatedAt).catch((error) =>
      console.warn('No se pudo guardar la consulta para verla sin conexión', error),
    );
  });
}

export async function borrarConsultas(): Promise<void> {
  const bd = await obtenerBd();
  await bd?.runAsync('DELETE FROM consultas');
}

/** Momento (ms) del dato guardado más reciente de las consultas en caché; null si no hay. */
export function ultimaActualizacion(qc: QueryClient): number | null {
  let ultima: number | null = null;
  for (const q of qc.getQueryCache().getAll()) {
    if (!seGuarda(q.queryKey) || q.state.data === undefined || !q.state.dataUpdatedAt) continue;
    ultima = Math.max(ultima ?? 0, q.state.dataUpdatedAt);
  }
  return ultima;
}
