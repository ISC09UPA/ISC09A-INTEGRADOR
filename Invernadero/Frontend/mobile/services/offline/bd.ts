import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

/**
 * Base local para trabajar sin conexión (expo-sqlite): las consultas de lectura guardadas y la cola de
 * envíos pendientes. En web no hay base (la app web siempre trabaja en línea).
 */
export type Parametro = string | number | null;

/** Lo que usa la app de expo-sqlite (las pruebas lo implementan con node:sqlite). */
export interface BdOffline {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: Parametro[]): Promise<unknown>;
  getAllAsync<T>(sql: string, ...params: Parametro[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...params: Parametro[]): Promise<T | null>;
}

const ESQUEMA = `
  CREATE TABLE IF NOT EXISTS consultas (
    clave TEXT PRIMARY KEY NOT NULL,
    datos TEXT NOT NULL,
    actualizado INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pendientes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario TEXT NOT NULL,
    tipo TEXT NOT NULL,
    datos TEXT NOT NULL,
    llave TEXT NOT NULL UNIQUE,
    creado INTEGER NOT NULL,
    intentos INTEGER NOT NULL DEFAULT 0
  );
`;

let bd: Promise<BdOffline | null> | null = null;

async function abrir(): Promise<BdOffline | null> {
  if (Platform.OS === 'web') return null;
  try {
    const base = await SQLite.openDatabaseAsync('offline.db');
    await base.execAsync(`PRAGMA journal_mode = WAL; ${ESQUEMA}`);
    return base as unknown as BdOffline;
  } catch (error) {
    console.warn('No se pudo abrir la base local; la app trabajará solo en línea.', error);
    return null;
  }
}

/** La base local (se abre una sola vez), o null si no hay (web). */
export function obtenerBd(): Promise<BdOffline | null> {
  bd ??= abrir();
  return bd;
}

/** Pruebas: usa otra base (y crea las tablas). */
export async function fijarBdParaPruebas(base: BdOffline | null): Promise<void> {
  if (base) await base.execAsync(ESQUEMA);
  bd = Promise.resolve(base);
}
