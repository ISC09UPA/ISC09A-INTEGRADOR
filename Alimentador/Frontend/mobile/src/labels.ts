import { colors } from '@/config';
import type { DepositLevel, Feeding, FeedingResult } from '@/types';

// Textos para los resultados de ciclo que reporta la Raspberry
export const RESULT_LABELS: Record<FeedingResult, string> = {
  PRUEBA_SIN_DISPENSAR: 'Prueba con motor deshabilitado',
  DISPENSADO: 'Comida servida',
  PLATO_LLENO: 'Plato con comida, no se sirvió',
  DEPOSITO_BAJO: 'Depósito vacío, no se sirvió',
  SIN_LECTURA_PLATO: 'Sin lectura del plato, no se sirvió',
  SIN_IDENTIFICACION: 'No se identificó una mascota',
  ERROR_CAMARA: 'Error de la cámara',
  ERROR_IDENTIFICACION: 'Custom Vision no respondió',
};

export const LEVEL_COLORS: Record<DepositLevel, string> = {
  LLENO: colors.success,
  MEDIO: colors.auto,
  BAJO: colors.primary,
  VACIO: colors.danger,
};

export const LEVEL_LABELS: Record<DepositLevel, string> = {
  LLENO: 'Lleno',
  MEDIO: 'Medio',
  BAJO: 'Bajo',
  VACIO: 'Vacío',
};

export const resultLabel = (f: Feeding) => RESULT_LABELS[f.evento] ?? f.evento;

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
