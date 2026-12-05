// Rangos de los ajustes del riego: los mismos que validan la API (ComandoDto) y la Raspberry (ajustes.py).

export const RANGOS = {
  humedadMinima: { min: 5, max: 90 },
  ventiladorEncender: { min: 15, max: 45 },
  ventiladorApagar: { min: 10, max: 44 },
  ventiladorMargen: 1,
  lamparaEncender: { min: 0, max: 20000 },
  lamparaApagar: { min: 10, max: 50000 },
  lamparaMargen: 50,
} as const;

/** "32,5" o "32.5" → 32.5; vacío o texto → NaN. */
export function numero(texto: string): number {
  const limpio = texto.trim().replace(',', '.');
  return limpio === '' ? Number.NaN : Number(limpio);
}

const fuera = (v: number, r: { min: number; max: number }) => !Number.isFinite(v) || v < r.min || v > r.max;

export function validarHumedad(valor: number): string | undefined {
  const r = RANGOS.humedadMinima;
  return fuera(valor, r) ? `La humedad mínima debe estar entre ${r.min} y ${r.max} %.` : undefined;
}

export function validarVentilador(encender: number, apagar: number): string | undefined {
  const { ventiladorEncender: e, ventiladorApagar: a, ventiladorMargen: m } = RANGOS;
  if (fuera(encender, e)) return `El ventilador debe encender entre ${e.min} y ${e.max} °C.`;
  if (fuera(apagar, a)) return `El ventilador debe apagar entre ${a.min} y ${a.max} °C.`;
  if (apagar > encender - m) return `La temperatura de apagado debe ser al menos ${m} °C menor que la de encendido.`;
  return undefined;
}

export function validarLampara(encender: number, apagar: number): string | undefined {
  const { lamparaEncender: e, lamparaApagar: a, lamparaMargen: m } = RANGOS;
  if (fuera(encender, e)) return `La lámpara debe encender entre ${e.min} y ${e.max} lux.`;
  if (fuera(apagar, a)) return `La lámpara debe apagar entre ${a.min} y ${a.max} lux.`;
  if (apagar < encender + m) return `La luz de apagado debe ser al menos ${m} lux mayor que la de encendido.`;
  return undefined;
}

/** Valor actual de la Raspberry como texto para el campo ("" si no se sabe). */
export function textoInicial(valor: number | undefined | null): string {
  return valor == null || !Number.isFinite(valor) ? '' : String(valor);
}
