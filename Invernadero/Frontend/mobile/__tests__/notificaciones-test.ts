import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSolicitarApi = jest.fn<(path: string, init?: RequestInit) => Promise<unknown>>();
const mockPermiso = jest.fn<() => Promise<{ status: string; canAskAgain: boolean }>>();
const mockToken = jest.fn<() => Promise<{ data: string }>>();
type Handler = { handleNotification: () => Promise<unknown> };
const handlerGuardado = () => (globalThis as { __handlerAviso?: Handler }).__handlerAviso;

jest.mock('../services/backendApi', () => ({
  backendApiEnabled: true,
  solicitarApi: (path: string, init?: RequestInit) => mockSolicitarApi(path, init),
}));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-constants', () => ({ expoConfig: { extra: { eas: { projectId: 'proyecto-prueba' } } } }));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: (h: unknown) => {
    (globalThis as { __handlerAviso?: unknown }).__handlerAviso = h;
  },
  getPermissionsAsync: () => mockPermiso(),
  requestPermissionsAsync: () => mockPermiso(),
  getExpoPushTokenAsync: () => mockToken(),
  setNotificationChannelAsync: async () => undefined,
  AndroidImportance: { HIGH: 4 },
}));

import {
  comportamientoAviso,
  fijarPreferenciasAviso,
  sincronizarPush,
} from '../services/notificacionesServices';

const TOKEN = 'ExponentPushToken[prueba]';

function cuerposPushToken(): Record<string, unknown>[] {
  return mockSolicitarApi.mock.calls
    .filter(([path]) => path === '/api/Dispositivos/push-token')
    .map(([, init]) => JSON.parse(String(init?.body)));
}

describe('comportamientoAviso (alerta con la app abierta)', () => {
  it('todo activado: banner, lista y sonido', () => {
    expect(comportamientoAviso({ notificaciones: true, sonido: true, avisosInternos: true })).toMatchObject({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
    });
  });

  it('"Sonido" apagado: se muestra pero no suena', () => {
    const c = comportamientoAviso({ notificaciones: true, sonido: false, avisosInternos: true });
    expect(c.shouldShowBanner).toBe(true);
    expect(c.shouldPlaySound).toBe(false);
  });

  it('"Avisos dentro de la aplicación" apagado: sin banner, pero queda en la lista', () => {
    const c = comportamientoAviso({ notificaciones: true, sonido: true, avisosInternos: false });
    expect(c.shouldShowBanner).toBe(false);
    expect(c.shouldShowList).toBe(true);
  });

  it('"Notificaciones" apagado manda sobre todo lo demás', () => {
    expect(comportamientoAviso({ notificaciones: false, sonido: true, avisosInternos: true })).toMatchObject({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
    });
  });

  it('el handler de expo-notifications usa las preferencias guardadas', async () => {
    fijarPreferenciasAviso({ notificaciones: true, sonido: false, avisosInternos: true });
    await expect(handlerGuardado()?.handleNotification()).resolves.toMatchObject({ shouldPlaySound: false });
    fijarPreferenciasAviso({ notificaciones: true, sonido: true, avisosInternos: true });
  });
});

describe('sincronizarPush (switch "Notificaciones")', () => {
  beforeEach(() => {
    mockSolicitarApi.mockReset();
    mockSolicitarApi.mockResolvedValue(undefined);
    mockPermiso.mockResolvedValue({ status: 'granted', canAskAgain: true });
    mockToken.mockResolvedValue({ data: TOKEN });
  });

  it('apagado: da de baja el teléfono en el servidor (aunque se registró en otra sesión)', async () => {
    await sincronizarPush(false);

    expect(cuerposPushToken()).toEqual([expect.objectContaining({ token: TOKEN, activo: false })]);
  });

  it('encendido: registra el teléfono con el usuario', async () => {
    await sincronizarPush(true, 'ana@x.com');

    expect(cuerposPushToken()).toEqual([expect.objectContaining({ token: TOKEN, activo: true, usuario: 'ana@x.com' })]);
  });

  it('apagado y sin permiso de notificaciones: no hay nada que dar de baja', async () => {
    await sincronizarPush(false); // olvida el token que registró la prueba anterior
    mockSolicitarApi.mockClear();
    mockPermiso.mockResolvedValue({ status: 'denied', canAskAgain: false });

    await sincronizarPush(false);

    expect(cuerposPushToken()).toEqual([]);
  });
});
