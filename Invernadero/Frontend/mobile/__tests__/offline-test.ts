import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient } from '@tanstack/react-query';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const mockGuardado = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (k: string) => mockGuardado.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockGuardado.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockGuardado.delete(k)),
}));

// Archivos en memoria (la foto pendiente se copia a documentos y se borra al mandarla)
jest.mock('expo-file-system', () => {
  const archivos = new Set<string>();
  const ruta = (partes: (string | { uri: string })[]) => partes.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class Directory {
    uri: string;
    constructor(...partes: (string | { uri: string })[]) {
      this.uri = ruta(partes);
    }
    create() {}
    get exists() {
      return [...archivos].some((a) => a.startsWith(`${this.uri}/`));
    }
    delete() {
      for (const a of [...archivos]) if (a.startsWith(`${this.uri}/`)) archivos.delete(a);
    }
  }
  class File {
    uri: string;
    constructor(...partes: (string | { uri: string })[]) {
      this.uri = ruta(partes);
    }
    get exists() {
      return archivos.has(this.uri);
    }
    async copy(destino: { uri: string }) {
      if (!archivos.has(this.uri)) throw new Error('No existe');
      archivos.add(destino.uri);
    }
    delete() {
      archivos.delete(this.uri);
    }
  }
  return { File, Directory, Paths: { document: { uri: 'file:///docs' } }, mockArchivos: archivos };
});

const mockSolicitarApi = jest.fn<(ruta: string, init?: RequestInit) => Promise<unknown>>();
jest.mock('../services/backendApi', () => {
  class BackendApiError extends Error {
    status?: number;
    constructor(message: string, codigo?: number) {
      super(message);
      this.status = codigo;
    }
  }
  return {
    backendApiEnabled: true,
    urlBaseApi: 'https://api.prueba',
    solicitarApi: (ruta: string, init?: RequestInit) => mockSolicitarApi(ruta, init),
    encabezadoSesion: () => ({}),
    conSesion: (f: object) => f,
    fijarTokenSesion: jest.fn(),
    descargarCsvApi: jest.fn(),
    siNoAutorizado: (fn: () => void) => {
      (globalThis as { mockAlNoAutorizado?: () => void }).mockAlNoAutorizado = fn;
    },
    BackendApiError,
  };
});

// La foto se identifica con la API real en otras pruebas; aquí solo importa que se mande una vez y con su llave
const mockIdentificar = jest.fn<(uri: string, llave?: string) => Promise<unknown>>();
jest.mock('../services/escaneosService', () => ({
  identificarPlanta: (uri: string, llave?: string) => mockIdentificar(uri, llave),
}));

/* eslint-disable import/first */
import { Alert } from 'react-native';
import { BackendApiError } from '../services/backendApi';
import { fijarBdParaPruebas, type BdOffline, type Parametro } from '../services/offline/bd';
import { MAX_EDAD_MS, restaurarConsultas, serializar, seGuarda } from '../services/offline/cacheConsultas';
import { contarPendientes, enviarOEncolar, fijarUsuarioCola, procesarCola } from '../services/offline/cola';
import { MENSAJE_SIN_RED, actualizarRed, hayRed } from '../services/offline/conexion';
import { configurarOffline } from '../services/offline';
import { alternarBomba, aplicarUmbral, registrarMedicion } from '../services/telemetriaService';
import { useSesion } from '../store/useSesionStore';
import { envioBackend } from '../src/voz/envio';
/* eslint-enable import/first */

const archivos = (jest.requireMock('expo-file-system') as { mockArchivos: Set<string> }).mockArchivos;

/** expo-sqlite de verdad no corre en Node: las mismas consultas SQL con node:sqlite. */
function bdEnMemoria(): BdOffline & { filas: (sql: string) => Record<string, unknown>[] } {
  const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
  const bd = new DatabaseSync(':memory:');
  return {
    execAsync: async (sql) => void bd.exec(sql),
    runAsync: async (sql, ...p: Parametro[]) => bd.prepare(sql).run(...p),
    getAllAsync: async <T>(sql: string, ...p: Parametro[]) => bd.prepare(sql).all(...p) as T[],
    getFirstAsync: async <T>(sql: string, ...p: Parametro[]) => (bd.prepare(sql).get(...p) as T | undefined) ?? null,
    filas: (sql) => bd.prepare(sql).all() as Record<string, unknown>[],
  };
}

const esperar = () => new Promise((r) => setTimeout(r, 0));
const MEDICION = { fecha: '2026-12-01', alturaCm: 20, hojas: 9 };
const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
let bd: ReturnType<typeof bdEnMemoria>;

function llaveDe(llamada: number): string | undefined {
  const init = mockSolicitarApi.mock.calls[llamada]?.[1];
  return (init?.headers as Record<string, string> | undefined)?.['Idempotency-Key'];
}

beforeAll(() => {
  configurarOffline(qc);
});

beforeEach(async () => {
  bd = bdEnMemoria();
  await fijarBdParaPruebas(bd);
  mockSolicitarApi.mockReset();
  mockIdentificar.mockReset();
  mockGuardado.clear();
  archivos.clear();
  qc.clear();
  actualizarRed(true);
  fijarUsuarioCola('u1');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('red', () => {
  it('sin datos de NetInfo (null) se supone que hay red; false en cualquiera = sin red', () => {
    expect(hayRed({ isConnected: null, isInternetReachable: null })).toBe(true);
    expect(hayRed({ isConnected: true, isInternetReachable: false })).toBe(false);
    expect(hayRed({ isConnected: false, isInternetReachable: null })).toBe(false);
  });
});

describe('consultas guardadas', () => {
  it('solo las de lectura de la lista: nunca usuarios, bitácora ni el token de teselas', () => {
    expect(seGuarda(['dispositivo'])).toBe(true);
    expect(seGuarda(['eventos', { tipo: 'riego' }])).toBe(true);
    expect(seGuarda(['viveros', 'albahaca'])).toBe(true);
    expect(seGuarda(['usuarios'])).toBe(false);
    expect(seGuarda(['bitacora'])).toBe(false);
    expect(seGuarda(['viveros', 'tokenTeselas'])).toBe(false);
    expect(seGuarda(['algoNuevo'])).toBe(false);
  });

  it('se escriben en SQLite al llegar, sin las excluidas', async () => {
    qc.setQueryData(['dispositivo'], { online: true });
    qc.setQueryData(['usuarios'], [{ email: 'otra@x.com' }]);
    qc.setQueryData(['bitacora'], [{ accion: 'regar' }]);
    qc.setQueryData(['viveros', 'tokenTeselas'], { token: 'corta-vida' });
    await esperar();

    expect(bd.filas('SELECT clave FROM consultas').map((f) => f.clave)).toEqual(['["dispositivo"]']);
  });

  it('el token de sesión nunca llega al teléfono aunque un dato traiga un Authorization', async () => {
    qc.setQueryData(['fotoCamara'], { fuente: { uri: 'u', headers: { Authorization: 'Bearer abc' } } });
    await esperar();

    const texto = JSON.stringify(bd.filas('SELECT datos FROM consultas'));
    expect(texto).not.toMatch(/Bearer|Authorization/i);
    expect(serializar({ a: 1, authorization: 'x' })).toBe('{"a":1}');
  });

  it('se restauran con su hora original y lo de más de 7 días se borra', async () => {
    const hace = Date.now() - 10 * 60_000;
    qc.setQueryData(['prediccion'], { umbral: 40 }, { updatedAt: hace });
    qc.setQueryData(['historial', 14], [1, 2], { updatedAt: hace - MAX_EDAD_MS });
    await esperar();
    qc.clear();

    await restaurarConsultas(qc);

    expect(qc.getQueryData(['prediccion'])).toEqual({ umbral: 40 });
    expect(qc.getQueryState(['prediccion'])?.dataUpdatedAt).toBe(hace);
    expect(qc.getQueryData(['historial', 14])).toBeUndefined();
    expect(bd.filas('SELECT clave FROM consultas')).toHaveLength(1);
  });
});

describe('cola de pendientes', () => {
  it('sin red la medición se guarda y al volver se manda una sola vez con su Idempotency-Key', async () => {
    actualizarRed(false);
    const enviar = jest.fn<(llave: string) => Promise<unknown>>();

    const r = await enviarOEncolar({ tipo: 'medicion', datos: MEDICION }, enviar);

    expect(r.estado).toBe('en_cola');
    expect(enviar).not.toHaveBeenCalled();
    await esperar();
    expect(contarPendientes()).toBe(1);

    mockSolicitarApi.mockResolvedValue({ id: 1 });
    actualizarRed(true); // al volver la red se manda sola
    await procesarCola();
    await procesarCola(); // otra vuelta ya no manda nada

    expect(mockSolicitarApi).toHaveBeenCalledTimes(1);
    expect(mockSolicitarApi.mock.calls[0][0]).toBe('/api/Mediciones');
    expect(llaveDe(0)).toMatch(/^[a-f0-9-]{36}$/);
    expect(contarPendientes()).toBe(0);
  });

  it('si la red se cae a medio envío, se encola con la MISMA llave (la API no la repite si sí llegó)', async () => {
    let primera = '';
    const r = await enviarOEncolar({ tipo: 'medicion', datos: MEDICION }, async (llave) => {
      primera = llave;
      throw new BackendApiError('No se pudo conectar');
    });
    expect(r.estado).toBe('en_cola');

    mockSolicitarApi.mockResolvedValue({ id: 1 });
    await procesarCola();

    expect(llaveDe(0)).toBe(primera);
  });

  it('error de red o 5xx: se queda y se reintenta con la misma llave; dos vueltas a la vez mandan una vez', async () => {
    actualizarRed(false);
    await enviarOEncolar({ tipo: 'medicion', datos: MEDICION }, jest.fn<(l: string) => Promise<unknown>>());
    actualizarRed(true);

    mockSolicitarApi.mockRejectedValueOnce(new BackendApiError('caída', 503));
    await procesarCola();
    expect(bd.filas('SELECT intentos FROM pendientes')).toEqual([{ intentos: 1 }]);

    mockSolicitarApi.mockImplementation(async () => {
      await esperar();
      return { id: 1 };
    });
    await Promise.all([procesarCola(), procesarCola()]);

    expect(mockSolicitarApi).toHaveBeenCalledTimes(2);
    expect(llaveDe(1)).toBe(llaveDe(0));
    expect(bd.filas('SELECT * FROM pendientes')).toHaveLength(0);
  });

  it('si la API lo rechaza (400) se descarta y se avisa; con 401 se queda para cuando vuelva a entrar', async () => {
    const aviso = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    actualizarRed(false);
    await enviarOEncolar({ tipo: 'medicion', datos: MEDICION }, jest.fn<(l: string) => Promise<unknown>>());
    await enviarOEncolar({ tipo: 'alerta_leida', datos: { id: '7' } }, jest.fn<(l: string) => Promise<unknown>>());
    actualizarRed(true);

    mockSolicitarApi
      .mockRejectedValueOnce(new BackendApiError('La altura no es válida', 400))
      .mockRejectedValueOnce(new BackendApiError('Sesión vencida', 401));
    await procesarCola();

    expect(aviso).toHaveBeenCalledWith('No se pudo enviar la medición pendiente', 'La altura no es válida');
    expect(bd.filas('SELECT tipo FROM pendientes')).toEqual([{ tipo: 'alerta_leida' }]);
  });

  it('la foto se copia a documentos, se identifica una vez con su llave y luego se borra', async () => {
    archivos.add('file:///cache/foto.jpg');
    actualizarRed(false);
    await enviarOEncolar({ tipo: 'identificar_foto', datos: { archivo: 'file:///cache/foto.jpg' } }, jest.fn<(l: string) => Promise<unknown>>());
    archivos.delete('file:///cache/foto.jpg'); // el sistema limpia la caché

    const guardada = [...archivos][0];
    expect(guardada).toMatch(/^file:\/\/\/docs\/pendientes\/[a-f0-9-]+\.jpg$/);

    actualizarRed(true);
    mockIdentificar.mockResolvedValue({ id: '1' });
    await procesarCola();

    expect(mockIdentificar).toHaveBeenCalledTimes(1);
    expect(mockIdentificar.mock.calls[0][0]).toBe(guardada);
    expect(guardada).toContain(mockIdentificar.mock.calls[0][1]);
    expect(archivos.size).toBe(0);
  });

  it('sin sesión no se encola (ni en web, sin base local)', async () => {
    fijarUsuarioCola(null);
    actualizarRed(false);

    await expect(
      enviarOEncolar({ tipo: 'medicion', datos: MEDICION }, jest.fn<(l: string) => Promise<unknown>>()),
    ).rejects.toThrow('Sin conexión');
  });

  it('con red y error de la API (400) se lanza como siempre, sin encolar', async () => {
    await expect(
      enviarOEncolar({ tipo: 'medicion', datos: MEDICION }, async () => {
        throw new BackendApiError('inválida', 400);
      }),
    ).rejects.toThrow('inválida');
    expect(bd.filas('SELECT * FROM pendientes')).toHaveLength(0);
  });

  it('registrarMedicion manda la llave solo si viene de la cola', async () => {
    mockSolicitarApi.mockResolvedValue({});
    await registrarMedicion(MEDICION);
    await registrarMedicion(MEDICION, 'llave-0001');

    expect(llaveDe(0)).toBeUndefined();
    expect(llaveDe(1)).toBe('llave-0001');
  });
});

describe('órdenes a la Raspberry sin red', () => {
  it('no se mandan ni se encolan', async () => {
    actualizarRed(false);

    await expect(alternarBomba(true)).rejects.toThrow(MENSAJE_SIN_RED);
    await expect(aplicarUmbral(40)).rejects.toThrow(MENSAJE_SIN_RED);
    await expect(envioBackend.enviar({ uri: 'file:///voz.aac' } as never)).rejects.toThrow(MENSAJE_SIN_RED);

    expect(mockSolicitarApi).not.toHaveBeenCalled();
    expect(bd.filas('SELECT * FROM pendientes')).toHaveLength(0);
  });

  it('el mensaje es el pedido', () => {
    expect(MENSAJE_SIN_RED).toBe('Sin conexión: la Raspberry sigue en automático');
  });
});

describe('sesión', () => {
  /** JWT sin firma (la app no la verifica: lo hace la API). */
  function token(sub: string): string {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    return `${b64({ alg: 'none' })}.${b64({ sub, email: 'a@x.com', name: 'Ana', role: 'operador', exp })}.x`;
  }

  async function conDatosYPendiente(): Promise<void> {
    qc.setQueryData(['dispositivo'], { online: true });
    actualizarRed(false);
    await enviarOEncolar({ tipo: 'medicion', datos: MEDICION }, jest.fn<(l: string) => Promise<unknown>>());
    await esperar();
  }

  it('sin red NO se cierra: entra con la sesión guardada y ve los datos guardados', async () => {
    mockGuardado.set('riegosmart.sesion', JSON.stringify({ token: token('u1'), expiraEn: '' }));
    await conDatosYPendiente();
    qc.clear(); // como al abrir la app
    mockSolicitarApi.mockRejectedValue(new BackendApiError('No se pudo conectar'));

    await useSesion.getState().inicializar();

    expect(useSesion.getState().usuario?.id).toBe('u1');
    expect(qc.getQueryData(['dispositivo'])).toEqual({ online: true });
    expect(contarPendientes()).toBe(1);
  });

  it('con un 401 se borran los datos guardados; la cola espera a que esa persona vuelva a entrar', async () => {
    await conDatosYPendiente();

    (globalThis as { mockAlNoAutorizado?: () => void }).mockAlNoAutorizado!();
    await esperar();

    expect(useSesion.getState().usuario).toBeNull();
    expect(qc.getQueryData(['dispositivo'])).toBeUndefined();
    expect(bd.filas('SELECT * FROM consultas')).toHaveLength(0);
    expect(bd.filas('SELECT * FROM pendientes')).toHaveLength(1);
  });

  it('al cerrar sesión se borran los datos guardados y la cola', async () => {
    await conDatosYPendiente();
    useSesion.setState({ usuario: { id: 'u1', nombre: 'Ana', email: 'a@x.com', rol: 'operador' } });

    await useSesion.getState().cerrarSesion();

    expect(bd.filas('SELECT * FROM consultas')).toHaveLength(0);
    expect(bd.filas('SELECT * FROM pendientes')).toHaveLength(0);
  });

  it('si entra otra cuenta, lo pendiente de la anterior no se manda con su sesión', async () => {
    await conDatosYPendiente();
    (globalThis as { mockAlNoAutorizado?: () => void }).mockAlNoAutorizado!(); // la sesión de u1 venció
    await esperar();
    mockGuardado.set('riegosmart.sesion', JSON.stringify({ token: token('u2'), expiraEn: '' }));
    mockSolicitarApi.mockResolvedValue({});
    actualizarRed(true);

    await useSesion.getState().inicializar();
    await procesarCola();

    expect(mockSolicitarApi).not.toHaveBeenCalledWith('/api/Mediciones', expect.anything());
    expect(bd.filas('SELECT * FROM pendientes')).toHaveLength(0);
  });
});
