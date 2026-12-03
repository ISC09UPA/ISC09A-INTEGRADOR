import type { Regla, Umbrales } from '../../types';

// MODO DEMOSTRACIÓN: reglas de ejemplo de la pestaña Reglas, que solo vive en el teléfono.
// Se borra en el Bloque 6, cuando Reglas se reemplaza por "Ajustes del riego" conectados a la Raspberry.

export const REGLAS_SEMILLA: Regla[] = [
  {
    id: 'r-riego-sequedad',
    nombre: 'Riego automático por sequedad',
    categoria: 'riego',
    activa: true,
    prioridad: 'alta',
    si: { sensor: 'humedadSuelo', operador: '<', umbral: '35', duranteMin: 10 },
    entonces: {
      actuador: 'bomba',
      accion: 'regar_volumen',
      volumenMl: 180,
      hastaValor: 60,
    },
    ultimaEjecucion: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 'r-ventilador-calor',
    nombre: 'Control térmico de mediodía',
    categoria: 'clima',
    activa: true,
    prioridad: 'media',
    si: { sensor: 'temperatura', operador: '>=', umbral: '30' },
    entonces: { actuador: 'ventilador', accion: 'encender' },
    ultimaEjecucion: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 'r-ventilador-frio',
    nombre: 'Apagar ventilador al enfriarse',
    categoria: 'clima',
    activa: true,
    prioridad: 'baja',
    si: { sensor: 'temperatura', operador: '<=', umbral: '28' },
    entonces: { actuador: 'ventilador', accion: 'apagar' },
  },
  {
    id: 'r-bloqueo-deposito',
    nombre: 'Seguridad antibloqueo por depósito bajo',
    categoria: 'seguridad',
    activa: true,
    prioridad: 'alta',
    si: { sensor: 'nivelDeposito', operador: '<', umbral: '10' },
    entonces: { actuador: 'bomba', accion: 'bloquear' },
    bloqueadaPorSeguridad: true,
  },
  {
    id: 'r-max-bomba',
    nombre: 'Tiempo máximo de bomba',
    categoria: 'seguridad',
    activa: true,
    prioridad: 'alta',
    si: { sensor: 'humedadSuelo', operador: '<', umbral: '99' },
    entonces: { actuador: 'bomba', accion: 'bloquear' },
    bloqueadaPorSeguridad: true,
  },
  {
    id: 'r-luces-fotoperiodo',
    nombre: 'Ciclo diurno de crecimiento',
    categoria: 'iluminacion',
    activa: true,
    prioridad: 'baja',
    si: { sensor: 'horario', operador: 'entre', umbral: '07:00-21:00' },
    entonces: { actuador: 'leds', accion: 'encender' },
  },
];

export const UMBRALES_SEMILLA: Umbrales = {
  humedadMinimaPct: 35,
  humedadObjetivoPct: 60,
  temperaturaVentiladorC: 30,
  temperaturaApagadoVentiladorC: 28,
  depositoCriticoPct: 10,
  maxBombaSeg: 10,
  esperaMinRiegosMin: 45,
};
