import AsyncStorage from '@react-native-async-storage/async-storage';
import { REGLAS_SEMILLA, UMBRALES_SEMILLA } from '@/mocks/datos';
import type { Regla, Umbrales } from '../types';

// MODO DEMOSTRACIÓN: almacenamiento local de la pestaña Reglas (no llega a la Raspberry).
// Plantas, escaneos, usuarios y eventos ya salen de la API; esto se borra en el Bloque 6.

const CLAVE = 'riegosmart.bd.v3';
/** Versión anterior con plantas y escaneos de ejemplo: se borra del teléfono. */
const CLAVE_ANTERIOR = 'riegosmart.bd.v2';

interface EstadoBd {
  reglas: Regla[];
  umbrales: Umbrales;
}

let estado: EstadoBd | null = null;
let cargando: Promise<EstadoBd> | null = null;
let colaPersistencia: Promise<void> = Promise.resolve();

function estadoSemilla(): EstadoBd {
  return { reglas: structuredClone(REGLAS_SEMILLA), umbrales: { ...UMBRALES_SEMILLA } };
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Mezcla lo guardado con las semillas, descartando datos con formato incorrecto. */
function fusionarGuardado(base: EstadoBd, bruto: string): EstadoBd {
  let guardado: unknown;
  try {
    guardado = JSON.parse(bruto);
  } catch {
    return base;
  }
  if (!esObjeto(guardado)) return base;
  const resultado: EstadoBd = { ...base };
  if (Array.isArray(guardado.reglas)) {
    resultado.reglas = guardado.reglas.filter((r) => esObjeto(r) && typeof r.id === 'string') as Regla[];
  }
  if (esObjeto(guardado.umbrales)) {
    const numericos = Object.entries(guardado.umbrales).filter(
      (par): par is [string, number] => typeof par[1] === 'number',
    );
    resultado.umbrales = { ...base.umbrales, ...Object.fromEntries(numericos) };
  }
  return resultado;
}

async function cargar(): Promise<EstadoBd> {
  if (estado) return estado;
  cargando ??= (async () => {
    const base = estadoSemilla();
    try {
      void AsyncStorage.removeItem(CLAVE_ANTERIOR).catch(() => undefined);
      const bruto = await AsyncStorage.getItem(CLAVE);
      estado = bruto ? fusionarGuardado(base, bruto) : base;
    } catch {
      estado = base;
    }
    return estado;
  })();
  return cargando;
}

async function persistir(): Promise<void> {
  if (!estado) return;
  const copia = JSON.stringify(estado);
  const escritura = colaPersistencia.catch(() => undefined).then(() => AsyncStorage.setItem(CLAVE, copia));
  colaPersistencia = escritura;
  await escritura;
}

export function espera(ms: number = 350): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

export async function leer(): Promise<EstadoBd> {
  await cargar();
  return estado as EstadoBd;
}

export async function escribir(mutacion: (bd: EstadoBd) => void): Promise<void> {
  const bd = await leer();
  mutacion(bd);
  await persistir();
}
