import type { AjustesRaspberry, Regla } from '../types';

/**
 * Reglas que la Raspberry ejecuta de verdad (Embebidos/main.py y ajustes.py) y qué ajuste usa cada
 * una. Las demás reglas solo existen en este teléfono.
 */
const AJUSTE_POR_REGLA: Record<string, keyof AjustesRaspberry> = {
  'r-riego-sequedad': 'humedadMinima',
  'r-ventilador-calor': 'temperaturaVentiladorOn',
  'r-ventilador-frio': 'temperaturaVentiladorOff',
  'r-bloqueo-deposito': 'nivelMinimo',
};

/** La regla de riego también tiene objetivo (hastaValor) y se pausa con "modo automático". */
export const REGLA_RIEGO = 'r-riego-sequedad';

export function esReglaDeRaspberry(id: string): boolean {
  return id in AJUSTE_POR_REGLA;
}

/**
 * Marca cada regla (en la Raspberry o solo en el teléfono) y pone en las de la Raspberry los
 * umbrales con los que está trabajando. Sin datos de la Raspberry (offline) se quedan los guardados.
 */
export function sincronizarConRaspberry(
  reglas: Regla[],
  ajustes: AjustesRaspberry | undefined,
  modoAuto: boolean | null | undefined,
): Regla[] {
  return reglas.map((regla) => {
    const parametro = AJUSTE_POR_REGLA[regla.id];
    if (!parametro) return { ...regla, enRaspberry: false };
    if (!ajustes) return { ...regla, enRaspberry: true };

    const sincronizada: Regla = {
      ...regla,
      enRaspberry: true,
      si: { ...regla.si, umbral: String(ajustes[parametro]) },
    };
    if (regla.id === REGLA_RIEGO) {
      sincronizada.entonces = { ...regla.entonces, hastaValor: ajustes.humedadObjetivo };
      if (typeof modoAuto === 'boolean') sincronizada.activa = modoAuto;
    }
    return sincronizada;
  });
}

/**
 * Ajustes a mandar a la Raspberry al guardar una regla suya; null si la regla es solo del teléfono.
 * Lanza un error legible si el umbral no es un número.
 */
export function ajustesDeRegla(regla: Regla): Partial<AjustesRaspberry> | null {
  const parametro = AJUSTE_POR_REGLA[regla.id];
  if (!parametro) return null;

  const umbral = Number(regla.si.umbral);
  if (!Number.isFinite(umbral)) throw new Error('El umbral debe ser un número.');

  const cambios: Partial<AjustesRaspberry> = { [parametro]: umbral };
  if (regla.id === REGLA_RIEGO && typeof regla.entonces.hastaValor === 'number') {
    cambios.humedadObjetivo = regla.entonces.hastaValor;
  }
  return cambios;
}
