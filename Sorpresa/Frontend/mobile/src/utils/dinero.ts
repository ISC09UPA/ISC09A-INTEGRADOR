/** Formatea un importe en pesos mexicanos: 15 -> "$15.00 MXN". */
export function formatearDinero(valor: number | null | undefined): string {
  const numero = Number(valor ?? 0);
  return `$${(Number.isFinite(numero) ? numero : 0).toFixed(2)} MXN`;
}
