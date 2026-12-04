const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function dosDigitos(valor: number): string {
  return String(valor).padStart(2, '0');
}

/** Formatea fechas ISO del backend en hora local del dispositivo. */
export function formatearFecha(iso: string | null | undefined): string {
  if (!iso) return '—';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return '—';

  return `${dosDigitos(fecha.getDate())} ${MESES[fecha.getMonth()]} · ${dosDigitos(fecha.getHours())}:${dosDigitos(fecha.getMinutes())}`;
}

export function formatearPeso(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return '—';
  return `${Number.isInteger(valor) ? valor : Number(valor.toFixed(2))} kg`;
}
