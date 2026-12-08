import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { BackendApiError } from '../backendApi';
import { identificarPlanta } from '../escaneosService';
import { marcarLeida, marcarTodasLeidas } from '../notificacionesServices';
import { registrarMedicion, type DatosMedicion } from '../telemetriaService';
import { obtenerBd } from './bd';
import { estaSinRed } from './conexion';

/**
 * Cola de envíos hechos sin conexión: mediciones, alertas leídas y fotos para identificar. Se manda sola, en orden,
 * al volver la red. Cada envío lleva una Idempotency-Key fija desde que se crea: si la respuesta se pierde y se
 * reintenta, la API devuelve la misma respuesta en vez de hacerlo otra vez (cada envío se hace una sola vez).
 *
 * Las órdenes a la Raspberry NO pasan por aquí: sin red se desactivan.
 */
export type Pendiente =
  | { tipo: 'medicion'; datos: DatosMedicion }
  | { tipo: 'alerta_leida'; datos: { id: string } }
  | { tipo: 'alertas_leidas'; datos: Record<string, never> }
  | { tipo: 'identificar_foto'; datos: { archivo: string } };

export type TipoPendiente = Pendiente['tipo'];

interface Fila {
  id: number;
  tipo: TipoPendiente;
  datos: string;
  llave: string;
}

const ENVIOS: { [T in TipoPendiente]: (datos: Extract<Pendiente, { tipo: T }>['datos'], llave: string) => Promise<unknown> } = {
  medicion: (datos, llave) => registrarMedicion(datos, llave),
  alerta_leida: (datos) => marcarLeida(datos.id), // marcar como leída dos veces no cambia nada
  alertas_leidas: () => marcarTodasLeidas(),
  identificar_foto: (datos, llave) => identificarPlanta(datos.archivo, llave),
};

/** Lo que dice la app cuando algo se guardó para después. */
export const MENSAJE_EN_COLA: Record<TipoPendiente, string> = {
  medicion: 'Sin conexión: la medición se guardó y se enviará sola al volver la red.',
  alerta_leida: 'Sin conexión: se marcará como leída al volver la red.',
  alertas_leidas: 'Sin conexión: se marcarán como leídas al volver la red.',
  identificar_foto: 'Sin conexión: la foto se identificará sola al volver la red. El resultado aparecerá en el historial.',
};

// ── Usuario, avisos y conteo ─────────────────────────────────────────────

let usuario: string | null = null;
let pendientes = 0;
const oyentes = new Set<() => void>();
let alEnviar: (tipo: TipoPendiente) => void = () => {};
let alRechazar: (tipo: TipoPendiente, mensaje: string) => void = () => {};

/** La cola es de quien la creó: solo se manda con su sesión. */
export function fijarUsuarioCola(id: string | null): void {
  usuario = id;
  void actualizarConteo();
}

export function configurarAvisosCola(avisos: {
  alEnviar: (tipo: TipoPendiente) => void;
  alRechazar: (tipo: TipoPendiente, mensaje: string) => void;
}): void {
  alEnviar = avisos.alEnviar;
  alRechazar = avisos.alRechazar;
}

async function actualizarConteo(): Promise<void> {
  const bd = await obtenerBd();
  const fila = bd && usuario
    ? await bd.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM pendientes WHERE usuario = ?', usuario)
    : null;
  const n = fila?.n ?? 0;
  if (n !== pendientes) {
    pendientes = n;
    oyentes.forEach((f) => f());
  }
}

export function contarPendientes(): number {
  return pendientes;
}

/** Cuántos envíos esperan la red (para el banner). */
export function usePendientes(): number {
  return useSyncExternalStore(
    (fn) => {
      oyentes.add(fn);
      return () => oyentes.delete(fn);
    },
    contarPendientes,
    contarPendientes,
  );
}

// ── Encolar ──────────────────────────────────────────────────────────────

/** Llave única por envío (no es secreta: solo evita repetirlo). */
export function nuevaLlave(): string {
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${hex(4)}-${hex(12)}`;
}

function carpetaFotos(): Directory {
  return new Directory(Paths.document, 'pendientes');
}

/** La foto se copia a documentos: la de caché la puede borrar el sistema antes de que vuelva la red. */
async function conservarFoto(uri: string, llave: string): Promise<string> {
  const carpeta = carpetaFotos();
  carpeta.create({ intermediates: true, idempotent: true });
  const destino = new File(carpeta, `${llave}.jpg`);
  await new File(uri).copy(destino);
  return destino.uri;
}

function borrarFoto(p: Pendiente): void {
  if (p.tipo !== 'identificar_foto') return;
  try {
    const archivo = new File(p.datos.archivo);
    if (archivo.exists) archivo.delete();
  } catch {
    // Ya no estaba
  }
}

/** Guarda el envío para mandarlo al volver la red. Devuelve false si no hay base local (web) o sesión. */
export async function encolar(p: Pendiente, llave = nuevaLlave()): Promise<boolean> {
  const bd = await obtenerBd();
  if (!bd || !usuario) return false;
  const datos = p.tipo === 'identificar_foto' ? { archivo: await conservarFoto(p.datos.archivo, llave) } : p.datos;
  await bd.runAsync(
    'INSERT OR IGNORE INTO pendientes (usuario, tipo, datos, llave, creado) VALUES (?, ?, ?, ?, ?)',
    usuario,
    p.tipo,
    JSON.stringify(datos),
    llave,
    Date.now(),
  );
  await actualizarConteo();
  return true;
}

/**
 * Sin respuesta de la API (red) o error temporal (408, 409 "en proceso", 429, 5xx): se vuelve a intentar después.
 * Cualquier otro (400, 403, 404, o la foto ya no existe) no se arregla reintentando.
 */
export function esReintentable(error: unknown): boolean {
  if (!(error instanceof BackendApiError)) return false;
  const s = error.status;
  return s === undefined || s === 408 || s === 409 || s === 429 || s >= 500;
}

export type ResultadoEnvio<T> = { estado: 'enviado'; respuesta: T } | { estado: 'en_cola' };

/**
 * Manda ahora si hay red; si no hay, o si la petición no llega a la API, lo deja en la cola (con la misma llave,
 * por si sí llegó). Los errores de la API (400, 403…) se lanzan como siempre.
 */
export async function enviarOEncolar<T>(p: Pendiente, enviar: (llave: string) => Promise<T>): Promise<ResultadoEnvio<T>> {
  const llave = nuevaLlave();
  if (!estaSinRed()) {
    try {
      return { estado: 'enviado', respuesta: await enviar(llave) };
    } catch (error) {
      if (!(error instanceof BackendApiError) || error.status !== undefined) throw error;
    }
  }
  if (!(await encolar(p, llave))) {
    throw new BackendApiError('Sin conexión. Intenta de nuevo cuando vuelva la red.');
  }
  return { estado: 'en_cola' };
}

// ── Mandar la cola ───────────────────────────────────────────────────────

let enCurso: Promise<void> | null = null;

/** Manda los pendientes en orden (uno a la vez). Si ya se está mandando, espera a esa vuelta. */
export function procesarCola(): Promise<void> {
  enCurso ??= procesar().finally(() => {
    enCurso = null;
  });
  return enCurso;
}

async function procesar(): Promise<void> {
  const bd = await obtenerBd();
  while (bd && usuario && !estaSinRed()) {
    const fila = await bd.getFirstAsync<Fila>(
      'SELECT id, tipo, datos, llave FROM pendientes WHERE usuario = ? ORDER BY id LIMIT 1',
      usuario,
    );
    if (!fila) break;
    const p = { tipo: fila.tipo, datos: JSON.parse(fila.datos) } as Pendiente;
    try {
      await (ENVIOS[p.tipo] as (d: unknown, l: string) => Promise<unknown>)(p.datos, fila.llave);
    } catch (error) {
      if (error instanceof BackendApiError && error.status === 401) break; // la sesión se cierra; la cola espera
      if (esReintentable(error)) {
        await bd.runAsync('UPDATE pendientes SET intentos = intentos + 1 WHERE id = ?', fila.id);
        break; // se reintenta al volver la red o al abrir la app
      }
      // La API lo rechazó (datos inválidos, sin permiso…): reintentar no cambiaría nada
      await bd.runAsync('DELETE FROM pendientes WHERE id = ?', fila.id);
      borrarFoto(p);
      await actualizarConteo();
      alRechazar(p.tipo, error instanceof Error ? error.message : 'Error desconocido.');
      continue;
    }
    await bd.runAsync('DELETE FROM pendientes WHERE id = ?', fila.id);
    borrarFoto(p);
    await actualizarConteo();
    alEnviar(p.tipo);
  }
}

/** Al cerrar sesión: la cola de este teléfono se borra (y las fotos guardadas). */
export async function borrarCola(): Promise<void> {
  const bd = await obtenerBd();
  await bd?.runAsync('DELETE FROM pendientes');
  try {
    const carpeta = carpetaFotos();
    if (carpeta.exists) carpeta.delete();
  } catch {
    // Nada que borrar
  }
  await actualizarConteo();
}

/** Al entrar otro usuario: lo pendiente de otras cuentas no se manda con esta sesión. */
export async function descartarDeOtrosUsuarios(id: string): Promise<void> {
  const bd = await obtenerBd();
  if (!bd) return;
  const ajenas = await bd.getAllAsync<Fila>('SELECT id, tipo, datos, llave FROM pendientes WHERE usuario <> ?', id);
  for (const f of ajenas) borrarFoto({ tipo: f.tipo, datos: JSON.parse(f.datos) } as Pendiente);
  await bd.runAsync('DELETE FROM pendientes WHERE usuario <> ?', id);
}
