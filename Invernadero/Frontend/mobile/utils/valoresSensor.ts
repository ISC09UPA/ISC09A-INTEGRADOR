/** Texto que se muestra cuando no hay dato (sensor sin lectura, API sin respuesta…). */
export const SIN_DATO = '—';

/**
 * Valor con su unidad, o "—" si no hay dato. El 0 sí es un dato (depósito vacío, 0 lx de noche),
 * por eso nunca se usa `?? 0` para rellenar lo que falta.
 * @param unidad Con el espacio que lleve: '%', ' °C', ' lx'.
 */
export function textoConUnidad(
  valor: number | null | undefined,
  unidad: string,
  decimales = 1,
): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) {
    return SIN_DATO;
  }
  return `${valor.toLocaleString('es-MX', { maximumFractionDigits: decimales })}${unidad}`;
}

/** Ancho de una barra de porcentaje (0-100). Sin dato, la barra queda vacía. */
export function anchoBarra(porcentaje: number | null | undefined): `${number}%` {
  if (porcentaje === null || porcentaje === undefined || !Number.isFinite(porcentaje)) {
    return '0%';
  }
  return `${Math.min(100, Math.max(0, porcentaje))}%`;
}

/**
 * "última hace 7 min" / "hace 3 h" / "hace 2 días" para una lectura que ya no es actual
 * (undefined si la fecha no es válida).
 */
export function ultimaHace(fechaIso: string | undefined, ahoraMs: number = Date.now()): string | undefined {
  const ms = fechaIso === undefined ? Number.NaN : Date.parse(fechaIso);
  if (!Number.isFinite(ms)) return undefined;
  const minutos = Math.max(0, Math.floor((ahoraMs - ms) / 60_000));
  if (minutos < 60) return `última hace ${Math.max(1, minutos)} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `última hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `última hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
}
