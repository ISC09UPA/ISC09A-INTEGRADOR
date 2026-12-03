import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Almacenamiento seguro en memoria
const mockGuardado = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (k: string) => mockGuardado.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockGuardado.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockGuardado.delete(k)),
}));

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
    solicitarApi: (ruta: string, init?: RequestInit) => mockSolicitarApi(ruta, init),
    fijarTokenSesion: jest.fn(),
    siNoAutorizado: (fn: () => void) => {
      // Los import se ejecutan antes que el resto del archivo: el callback se guarda en globalThis
      (globalThis as { mockAlNoAutorizado?: () => void }).mockAlNoAutorizado = fn;
    },
    BackendApiError,
  };
});

// eslint-disable-next-line import/first
import { desregistrarPush, tokenPushGuardado } from '../services/notificacionesServices';
// eslint-disable-next-line import/first
import { useSesion } from '../store/useSesionStore';
// eslint-disable-next-line import/first
import { validarContrasenaNueva } from '../src/components/auth/CampoContrasena';

const TOKEN = 'ExponentPushToken[abc]';

describe('baja del push', () => {
  beforeEach(() => {
    mockGuardado.clear();
    mockSolicitarApi.mockReset();
  });

  it('usa el token mockGuardado en almacenamiento seguro (sobrevive a reiniciar la app) y la baja sin sesión', async () => {
    mockGuardado.set('riegosmart.pushToken', TOKEN);
    mockSolicitarApi.mockResolvedValue(undefined);

    await desregistrarPush();

    expect(mockSolicitarApi).toHaveBeenCalledWith('/api/Dispositivos/push-token/baja', {
      method: 'POST',
      body: JSON.stringify({ token: TOKEN }),
    });
    expect(await tokenPushGuardado()).toBeNull();
  });

  it('si no hay red, conserva el token para intentarlo después', async () => {
    mockGuardado.set('riegosmart.pushToken', TOKEN);
    mockSolicitarApi.mockRejectedValue(new Error('sin red'));

    await desregistrarPush();

    expect(await tokenPushGuardado()).toBe(TOKEN);
  });

  it('sin token mockGuardado no llama a la API', async () => {
    await desregistrarPush();
    expect(mockSolicitarApi).not.toHaveBeenCalled();
  });

  it('el cierre automático por 401 también da de baja el push', async () => {
    mockGuardado.set('riegosmart.pushToken', TOKEN);
    mockSolicitarApi.mockResolvedValue(undefined);
    useSesion.setState({ usuario: { id: '1', nombre: 'Ana', email: 'a@x.com', rol: 'operador' } });

    const alNoAutorizado = (globalThis as { mockAlNoAutorizado?: () => void }).mockAlNoAutorizado;
    expect(alNoAutorizado).toBeDefined();
    alNoAutorizado!();
    await new Promise((r) => setTimeout(r, 0));

    expect(useSesion.getState().usuario).toBeNull();
    expect(mockSolicitarApi).toHaveBeenCalledWith('/api/Dispositivos/push-token/baja', expect.anything());
  });
});

describe('validarContrasenaNueva', () => {
  it.each([
    ['corta', 'corta', 'Usa al menos 8 caracteres.'],
    ['a'.repeat(129), 'a'.repeat(129), 'Usa máximo 128 caracteres.'],
    ['secreta123', 'secreta124', 'Las contraseñas no coinciden.'],
  ])('%p / %p -> %p', (nueva, confirmacion, error) => {
    expect(validarContrasenaNueva(nueva, confirmacion)).toBe(error);
  });

  it('válida', () => {
    expect(validarContrasenaNueva('secreta123', 'secreta123')).toBeUndefined();
  });
});
