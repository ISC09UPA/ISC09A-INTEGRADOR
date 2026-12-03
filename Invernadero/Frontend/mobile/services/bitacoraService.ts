import { solicitarApi } from './backendApi';

// Bitácora de comandos (solo admin): GET /api/Bitacora?pagina=&tamano= (máximo 100 por página).

export type ResultadoBitacora = 'ok' | 'rechazado_rpi' | 'sin_permiso' | 'limite' | 'paro' | 'no_disponible';

export interface EntradaBitacora {
  id: number;
  fechaHora: string;
  usuarioId: number | null;
  usuario: string | null;
  rol: string | null;
  accion: string;
  parametros: string | null;
  origen: 'app' | 'voz';
  resultado: ResultadoBitacora | string;
  status: number | null;
  mensaje: string | null;
}

export interface PaginaBitacora {
  pagina: number;
  tamano: number;
  total: number;
  elementos: EntradaBitacora[];
}

export const TAMANO_PAGINA = 30;

export function listarBitacora(pagina: number, tamano = TAMANO_PAGINA): Promise<PaginaBitacora> {
  return solicitarApi<PaginaBitacora>(`/api/Bitacora?pagina=${pagina}&tamano=${tamano}`);
}

const NOMBRE_ACCION: Record<string, string> = {
  regar: 'Regar',
  detener_riego: 'Detener riego',
  ventilador: 'Ventilador',
  lampara: 'Lámpara',
  modo_auto: 'Modo automático',
  paro_emergencia: 'Paro de emergencia',
  umbral: 'Umbral de humedad',
};

const NOMBRE_RESULTADO: Record<string, string> = {
  ok: 'Ejecutado',
  rechazado_rpi: 'Rechazado por la Raspberry',
  sin_permiso: 'Sin permiso',
  limite: 'Límite de riegos',
  paro: 'Bloqueado por paro',
  no_disponible: 'Raspberry desconectada',
};

export function nombreAccion(accion: string): string {
  return NOMBRE_ACCION[accion] ?? accion;
}

export function nombreResultado(resultado: string): string {
  return NOMBRE_RESULTADO[resultado] ?? resultado;
}

/** ok = verde; los rechazos por regla de la API = error; lo demás = aviso. */
export function tonoResultado(resultado: string): 'ok' | 'error' | 'aviso' {
  if (resultado === 'ok') return 'ok';
  if (resultado === 'sin_permiso' || resultado === 'limite' || resultado === 'paro') return 'error';
  return 'aviso';
}

/** Hay más páginas después de esta. */
export function hayMas(pagina: PaginaBitacora): boolean {
  return pagina.pagina * pagina.tamano < pagina.total;
}
