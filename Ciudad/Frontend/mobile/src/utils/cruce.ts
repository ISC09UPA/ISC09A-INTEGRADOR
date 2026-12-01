import type { ColoresCruce } from '@/constants/cruce-theme';
import type { ColorLuz, EstadoCruceDto, NivelTrafico, TipoEmergencia } from '@/types/cruce';

/** Orden y nombres de los accesos; el numero es el mismo del protocolo del ESP32. */
export const ACCESOS = [
  { numero: 1, nombre: 'Acceso 1', letra: '1', calle: 'Av. Central' },
  { numero: 2, nombre: 'Acceso 2', letra: '2', calle: 'Av. Central' },
  { numero: 3, nombre: 'Acceso 3', letra: '3', calle: 'Calle 8' },
  { numero: 4, nombre: 'Acceso 4', letra: '4', calle: 'Calle 8' },
] as const;

export function nombreAcceso(numero: number): string {
  return ACCESOS.find((a) => a.numero === numero)?.nombre ?? 'Todos';
}

/** El ESP32 da el turno 1 → 2 → 3 → 4 → (todos en rojo) → 1. */
export function siguienteAcceso(accesoEnTurno: number): number {
  return accesoEnTurno >= 4 || accesoEnTurno <= 0 ? 1 : accesoEnTurno + 1;
}

/** Texto para la fase que reporta el ESP32 (linea EST:). */
export function textoFase(fase: string): string {
  switch (fase) {
    case 'VERDE':
      return 'Verde';
    case 'PARPADEO':
      return 'Verde · aviso de cambio';
    case 'AMARILLO':
      return 'Amarillo';
    case 'ROJO_FIN':
      return 'Cierre en rojo';
    case 'TODOS_ROJO':
      return 'Todos en rojo';
    case 'MANUAL':
      return 'Control manual';
    case 'AMBULANCIA':
      return 'Corredor de emergencia';
    default:
      return 'Esperando al ESP32…';
  }
}

/** Milisegundos que le quedan a la fase, contando desde que llego el estado. */
export function msRestantes(estado: EstadoCruceDto, recibidoEn: number, ahora: number): number {
  if (estado.duracionFaseMs <= 0) return 0;
  const transcurrido = estado.msTranscurridos + Math.max(0, ahora - recibidoEn);
  return Math.max(0, estado.duracionFaseMs - transcurrido);
}

/** 3200 → "00:03.2"  ·  75000 → "01:15" */
export function formatoTiempo(ms: number, conDecimas = false): string {
  const totalSeg = Math.floor(ms / 1000);
  const min = Math.floor(totalSeg / 60);
  const seg = totalSeg % 60;
  const base = `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
  return conDecimas && min === 0 ? `${base}.${Math.floor((ms % 1000) / 100)}` : base;
}

export function colorDeLuz(colores: ColoresCruce, luz: ColorLuz | null): string {
  switch (luz) {
    case 'verde':
      return colores.luzVerde;
    case 'amarillo':
      return colores.luzAmarilla;
    case 'rojo':
      return colores.luzRoja;
    default:
      return colores.luzApagada;
  }
}

export function textoNivel(nivel: NivelTrafico): string {
  return nivel === 'alto' ? 'Alto' : nivel === 'medio' ? 'Medio' : 'Bajo';
}

/** Verde / ambar / rojo segun el nivel de trafico (graficas y chips). */
export function colorNivel(colores: ColoresCruce, nivel: NivelTrafico | null): string {
  if (nivel === 'alto') return colores.peligro;
  if (nivel === 'medio') return colores.aviso;
  if (nivel === 'bajo') return colores.acento;
  return colores.borde;
}

/** 8 -> "8:00", 18 -> "18:00". */
export function textoHora(hora: number): string {
  return `${hora}:00`;
}

export const TIPOS_EMERGENCIA: { valor: TipoEmergencia; etiqueta: string }[] = [
  { valor: 'medica', etiqueta: 'Médica' },
  { valor: 'incendio', etiqueta: 'Incendio' },
  { valor: 'seguridad', etiqueta: 'Seguridad' },
];

export function textoTipoEmergencia(tipo: TipoEmergencia): string {
  return TIPOS_EMERGENCIA.find((t) => t.valor === tipo)?.etiqueta ?? tipo;
}

/** Accesos 1-2 y 3-4 no pueden tener paso (verde o amarillo) a la vez. */
export function hayConflicto(colores: (ColorLuz | null)[]): boolean {
  const daPaso = (c: ColorLuz | null) => c === 'verde' || c === 'amarillo';
  const norteSur = daPaso(colores[0] ?? null) || daPaso(colores[1] ?? null);
  const esteOeste = daPaso(colores[2] ?? null) || daPaso(colores[3] ?? null);
  return norteSur && esteOeste;
}

export function horaCorta(iso: string): string {
  const fecha = new Date(iso);
  return `${String(fecha.getHours()).padStart(2, '0')}:${String(fecha.getMinutes()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Prediccion del estado: la app muestra el resultado de un comando en cuanto
// se toca el boton, sin esperar el viaje a Azure IoT Hub y de regreso (~0.5 s).
// Al llegar la respuesta del backend se reemplaza por el estado real, y si el
// comando falla se regresa a como estaba. Mismas reglas que
// SemaforoControllerBase en el backend.
// ---------------------------------------------------------------------------

type Prediccion = (actual: EstadoCruceDto) => EstadoCruceDto;

function conColores(actual: EstadoCruceDto, color: (numero: number) => ColorLuz | null): EstadoCruceDto['accesos'] {
  return actual.accesos.map((a) => ({ ...a, color: color(a.numero) }));
}

/** Adaptativo o fijo: el ESP32 reinicia el ciclo desde "todos en rojo". */
export function predecirCicloAutomatico(adaptativo: boolean): Prediccion {
  return (actual) => ({
    ...actual,
    modo: 'auto',
    adaptativo,
    accesoAmbulancia: null,
    accesoEnTurno: 0,
    fase: 'TODOS_ROJO',
    duracionFaseMs: 500,
    msTranscurridos: 0,
    accesos: conColores(actual, () => 'rojo'),
  });
}

/** Al entrar a manual el ESP32 apaga todo; luego se aplican los colores dados. */
export function predecirManual(colores: { acceso: number; color: ColorLuz }[] = []): Prediccion {
  return (actual) => {
    const yaEnManual = actual.modo === 'manual';
    return {
      ...actual,
      modo: 'manual',
      accesoAmbulancia: null,
      accesoEnTurno: 0,
      fase: 'MANUAL',
      duracionFaseMs: 0,
      msTranscurridos: 0,
      accesos: conColores(
        actual,
        (n) =>
          colores.find((c) => c.acceso === n)?.color ??
          (yaEnManual ? (actual.accesos.find((a) => a.numero === n)?.color ?? null) : null)
      ),
    };
  };
}

/** Corredor de emergencia: verde al acceso de la ambulancia, rojo a los demas. */
export function predecirEmergencia(acceso: number): Prediccion {
  return (actual) => ({
    ...actual,
    modo: 'ambulancia',
    accesoAmbulancia: acceso,
    accesoEnTurno: acceso,
    fase: 'AMBULANCIA',
    duracionFaseMs: 0,
    msTranscurridos: 0,
    accesos: conColores(actual, (n) => (n === acceso ? 'verde' : 'rojo')),
  });
}

/** Al terminar la emergencia el ESP32 regresa solo al ciclo automatico. */
export function predecirFinEmergencia(): Prediccion {
  return (actual) => predecirCicloAutomatico(actual.adaptativo)(actual);
}
