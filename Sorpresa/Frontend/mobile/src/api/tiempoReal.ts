import { API_URL } from './client';
import { actualizarConexion, registrarLatencia } from './conexion';

/**
 * Conexión WebSocket persistente con el backend (/ws).
 * - Se autentica con el JWT en el primer mensaje (no en la URL).
 * - Ping cada 10 s: mide latencia y detecta conexiones muertas (sin pong en 5 s).
 * - Reconexión automática con espera creciente (1 s … 15 s).
 * - Al (re)conectar emite "conectado" para que cada pantalla recargue lo que se perdió.
 */
export type TipoMensaje = 'comando' | 'renta' | 'locker' | 'conectado';

export interface DatosComando {
  commandId: string;
  rentaId: number | null;
  lockerCodigo: string;
  estado: string;
  respuestaDispositivo?: string | null;
  actualizadoUtc?: string | null;
  latenciaMs?: number | null;
}
export interface DatosRenta { rentaId: number; estado?: string; lockerId?: number }
export interface DatosLocker { lockerId?: number; codigo?: string; estado?: string; evento?: string }

type Oyente = (datos: unknown) => void;

const URL_WS = `${API_URL.replace(/^http/i, 'ws').replace(/\/+$/, '')}/ws`;
const INTERVALO_PING_MS = 10_000;
const PLAZO_PONG_MS = 5_000;
const ESPERA_MAXIMA_MS = 15_000;
export const CIERRE_TOKEN_INVALIDO = 4401;

const oyentes = new Map<TipoMensaje, Set<Oyente>>();

export function suscribir(tipo: 'comando', fn: (d: DatosComando) => void): () => void;
export function suscribir(tipo: 'renta', fn: (d: DatosRenta) => void): () => void;
export function suscribir(tipo: 'locker', fn: (d: DatosLocker) => void): () => void;
export function suscribir(tipo: 'conectado', fn: () => void): () => void;
export function suscribir(tipo: TipoMensaje, fn: (d: never) => void) {
  if (!oyentes.has(tipo)) oyentes.set(tipo, new Set());
  oyentes.get(tipo)!.add(fn as Oyente);
  return () => { oyentes.get(tipo)?.delete(fn as Oyente); };
}

function emitir(tipo: TipoMensaje, datos?: unknown) {
  oyentes.get(tipo)?.forEach((fn) => {
    try { fn(datos); } catch { /* un oyente con error no rompe a los demás */ }
  });
}

interface Opciones {
  obtenerToken: () => Promise<string | null>;
  /** El servidor rechazó el token (vencido/ inválido) y no hay uno nuevo. */
  alTokenInvalido: () => void;
}

/** Inicia la conexión; devuelve la función para detenerla (al cerrar sesión). */
export function iniciarTiempoReal({ obtenerToken, alTokenInvalido }: Opciones) {
  let ws: WebSocket | null = null;
  let detenido = false;
  let espera = 1000;
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  let plazoPong: ReturnType<typeof setTimeout> | undefined;
  let tokenUsado: string | null = null;

  const limpiarTimers = () => {
    if (ping) clearInterval(ping);
    if (plazoPong) clearTimeout(plazoPong);
    ping = undefined;
    plazoPong = undefined;
  };

  const programar = (ms = espera) => {
    if (detenido) return;
    if (temporizador) clearTimeout(temporizador);
    temporizador = setTimeout(() => void conectar(), ms);
    espera = Math.min(espera * 2, ESPERA_MAXIMA_MS);
  };

  const enviarPing = () => {
    if (ws?.readyState !== 1) return;
    ws.send(JSON.stringify({ tipo: 'ping', t: Date.now() }));
    if (plazoPong) clearTimeout(plazoPong);
    // Sin pong a tiempo: la conexión está muerta aunque el sistema no lo haya notado.
    plazoPong = setTimeout(() => ws?.close(), PLAZO_PONG_MS);
  };

  const conectar = async () => {
    if (detenido) return;
    const token = await obtenerToken().catch(() => null);
    if (!token) { actualizarConexion({ ws: 'desconectado' }); return; }
    tokenUsado = token;

    actualizarConexion({ ws: 'conectando' });
    let socket: WebSocket;
    try {
      socket = new WebSocket(URL_WS);
    } catch {
      actualizarConexion({ ws: 'desconectado' });
      programar();
      return;
    }
    ws = socket;

    socket.onopen = () => socket.send(JSON.stringify({ tipo: 'auth', token }));
    socket.onmessage = (e) => {
      let m: { tipo?: string; datos?: unknown; t?: number };
      try { m = JSON.parse(String(e.data)); } catch { return; }
      switch (m.tipo) {
        case 'bienvenida':
          espera = 1000;
          actualizarConexion({ ws: 'conectado', enLinea: true });
          limpiarTimers();
          ping = setInterval(enviarPing, INTERVALO_PING_MS);
          enviarPing();
          emitir('conectado');
          break;
        case 'pong':
          if (plazoPong) clearTimeout(plazoPong);
          if (typeof m.t === 'number') registrarLatencia(Date.now() - m.t);
          break;
        case 'comando':
        case 'renta':
        case 'locker':
          emitir(m.tipo, m.datos);
          break;
        default:
          break;
      }
    };
    socket.onerror = () => { /* onclose decide */ };
    socket.onclose = (e) => {
      if (ws === socket) ws = null;
      limpiarTimers();
      actualizarConexion({ ws: 'desconectado' });
      if (detenido) return;
      if (e.code === CIERRE_TOKEN_INVALIDO) {
        // Si mientras tanto se guardó otro token, reintenta con él; si no, la sesión venció.
        void obtenerToken().then((nuevo) => {
          if (nuevo && nuevo !== tokenUsado) programar(0);
          else alTokenInvalido();
        });
        return;
      }
      programar();
    };
  };

  /** Reconecta ya (al volver la app a primer plano o recuperar la red). */
  const reconectarAhora = () => {
    if (detenido) return;
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) { enviarPing(); return; }
    espera = 1000;
    programar(0);
  };

  void conectar();

  return {
    reconectarAhora,
    detener() {
      detenido = true;
      if (temporizador) clearTimeout(temporizador);
      limpiarTimers();
      ws?.close(1000, 'cierre de sesión');
      ws = null;
      actualizarConexion({ ws: 'desconectado' });
    },
  };
}
