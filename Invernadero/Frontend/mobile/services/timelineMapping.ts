import type { EventoTimeline, TipoEventoTimeline } from '../types';

/** Alerta como la devuelve GET /api/Alertas. */
export interface AlertaApi {
  id: number;
  tipo: string;
  nivel: 'critica' | 'advertencia' | 'info';
  titulo: string;
  mensaje: string;
  valor?: number | null;
  fechaHora: string;
  leida: boolean;
}

export const TAMANO_PAGINA = 10;

export interface FiltrosTimeline {
  tipo?: TipoEventoTimeline | 'todo';
  plantaId?: string | 'todas';
  /** Solo eventos desde esta fecha (ISO). Se aplica ANTES de paginar. */
  desde?: string;
  pagina?: number;
}

export interface ResumenDia {
  riegos: number;
  aguaMl: number;
  alertas: number;
  /** Fecha del riego más reciente (de cualquier día), o null si no hay. */
  ultimoRiego: string | null;
}

export interface PaginaTimeline {
  eventos: EventoTimeline[];
  totalFiltrado: number;
  hayMas: boolean;
  siguientePagina: number | null;
  resumenHoy: ResumenDia;
}

/**
 * Alerta de la API → evento del timeline. "riego_realizado" se descarta: ese riego ya
 * aparece con sus datos desde /api/Riegos y saldría repetido.
 */
export function alertaAEvento(alerta: AlertaApi): EventoTimeline | null {
  if (alerta.tipo === 'riego_realizado') return null;

  const tipo: TipoEventoTimeline =
    alerta.tipo === 'temperatura_alta' ? 'clima' : alerta.tipo === 'enfermedad_detectada' ? 'ia' : 'alerta';

  return {
    id: `alerta-${alerta.id}`,
    tipo,
    titulo: alerta.titulo,
    descripcion: alerta.mensaje,
    fecha: alerta.fechaHora,
    nivelDepositoPct:
      alerta.tipo === 'deposito_vacio' && typeof alerta.valor === 'number' ? alerta.valor : undefined,
    picoTemperaturaC:
      alerta.tipo === 'temperatura_alta' && typeof alerta.valor === 'number' ? alerta.valor : undefined,
    origen: 'sistema',
  };
}

const ms = (iso: string) => {
  const valor = Date.parse(iso);
  return Number.isNaN(valor) ? 0 : valor;
};

/** Junta riegos y alertas, más recientes primero. */
export function combinarEventos(riegos: EventoTimeline[], alertas: AlertaApi[]): EventoTimeline[] {
  const deAlertas = alertas.map(alertaAEvento).filter((e): e is EventoTimeline => e !== null);
  return [...riegos, ...deAlertas].sort((a, b) => ms(b.fecha) - ms(a.fecha));
}

/** Filtra por tipo, planta y fecha, y luego pagina (el orden importa: ver FiltrosTimeline.desde). */
export function filtrarYPaginar(
  todos: EventoTimeline[],
  filtros: FiltrosTimeline,
  ahoraMs: number,
): PaginaTimeline {
  const desdeMs = filtros.desde ? ms(filtros.desde) : Number.NEGATIVE_INFINITY;
  const filtrados = todos.filter(
    (e) =>
      (!filtros.tipo || filtros.tipo === 'todo' || e.tipo === filtros.tipo) &&
      (!filtros.plantaId || filtros.plantaId === 'todas' || e.plantaId === filtros.plantaId) &&
      ms(e.fecha) >= desdeMs,
  );

  const pagina = filtros.pagina ?? 0;
  const inicio = pagina * TAMANO_PAGINA;
  const eventos = filtrados.slice(inicio, inicio + TAMANO_PAGINA);
  const hayMas = filtrados.length > inicio + eventos.length;

  return {
    eventos,
    totalFiltrado: filtrados.length,
    hayMas,
    siguientePagina: hayMas ? pagina + 1 : null,
    resumenHoy: resumenDelDia(todos, ahoraMs),
  };
}

/** Indicadores de hoy (día local) sobre TODOS los eventos, no solo las páginas cargadas. */
export function resumenDelDia(todos: EventoTimeline[], ahoraMs: number): ResumenDia {
  const hoy = new Date(ahoraMs).toDateString();
  const deHoy = todos.filter((e) => new Date(ms(e.fecha)).toDateString() === hoy);
  const riegosHoy = deHoy.filter((e) => e.tipo === 'riego');
  const ultimoRiego = todos
    .filter((e) => e.tipo === 'riego')
    .reduce<string | null>((ultimo, e) => (ultimo === null || ms(e.fecha) > ms(ultimo) ? e.fecha : ultimo), null);

  return {
    riegos: riegosHoy.length,
    aguaMl: Math.round(riegosHoy.reduce((total, e) => total + (e.volumenMl ?? 0), 0)),
    alertas: deHoy.filter((e) => e.tipo !== 'riego').length,
    ultimoRiego,
  };
}
