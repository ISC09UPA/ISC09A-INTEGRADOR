const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function dosDigitos(valor: number): string {
  return String(valor).padStart(2, '0');
}

/** Formatea fechas ISO del backend en hora local del dispositivo. */
export function formatearFecha(iso: string | null | undefined): string {
  if (!iso) return '—';
  // El backend envía UTC; si una fecha llega sin zona (datos antiguos) se interpreta
  // como UTC y no como hora local, para no desfasar la hora mostrada.
  const conZona = /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
  const fecha = new Date(conZona);
  if (Number.isNaN(fecha.getTime())) return '—';

  return `${dosDigitos(fecha.getDate())} ${MESES[fecha.getMonth()]} · ${dosDigitos(fecha.getHours())}:${dosDigitos(fecha.getMinutes())}`;
}

export function formatearPeso(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return '—';
  return `${Number.isInteger(valor) ? valor : Number(valor.toFixed(2))} kg`;
}
