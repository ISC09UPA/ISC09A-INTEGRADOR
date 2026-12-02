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
