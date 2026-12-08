import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { API_URL } from '@/config';
import type {
  AuthResponse,
  Device,
  Feeding,
  FeedingSource,
  LevelChange,
  ManualFeedResponse,
  Pet,
  PetInput,
  PetStats,
  Recognition,
  User,
} from '@/types';

const TOKEN_KEY = 'petfeeder_token';

// SecureStore protege el token en el celular. En navegador se conserva solo en memoria.
let browserToken: string | null = null;
export const tokenStore = {
  get: async () => Platform.OS === 'web' ? browserToken : SecureStore.getItemAsync(TOKEN_KEY),
  set: async (token: string) => {
    if (Platform.OS === 'web') browserToken = token;
    else await SecureStore.setItemAsync(TOKEN_KEY, token);
  },
  clear: async () => {
    if (Platform.OS === 'web') browserToken = null;
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
  },
};

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await tokenStore.get();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('No se pudo conectar con el servidor. Revisa tu internet.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && onUnauthorized) onUnauthorized();
    // Sin "error": ASP.NET rechazó el cuerpo antes del controlador (dato con formato inválido).
    if (data.error) throw new Error(data.error);
    if (res.status === 400) throw new Error('Algún dato tiene un formato inválido. Revisa fecha, peso y meta diaria.');
    throw new Error(`Ocurrió un error (código ${res.status}). Intenta de nuevo.`);
  }
  return data as T;
}

type FeedingsQuery = { source?: FeedingSource; offset?: number; limit?: number };

export const api = {
  login: (email: string, password: string) => request<AuthResponse>('POST', '/api/auth/login', { email, password }),
  register: (name: string, email: string, password: string) =>
    request<AuthResponse>('POST', '/api/auth/register', { name, email, password }),
  me: () => request<User>('GET', '/api/auth/me'),
  pets: () => request<Pet[]>('GET', '/api/pets'),
  createPet: (pet: PetInput) => request<Pet>('POST', '/api/pets', pet),
  updatePet: (id: number, pet: PetInput) => request<Pet>('PUT', `/api/pets/${id}`, pet),
  deletePet: (id: number) => request<unknown>('DELETE', `/api/pets/${id}`),
  stats: (id: number) => request<PetStats>('GET', `/api/pets/${id}/stats`),
  feedings: (id: number, { source, offset = 0, limit = 20 }: FeedingsQuery = {}) =>
    request<Feeding[]>(
      'GET',
      `/api/pets/${id}/feedings?limit=${limit}&offset=${offset}${source ? `&source=${source}` : ''}`
    ),
  // "Servir ahora": el backend manda ALIMENTAR a la Raspberry por Service Bus
  feed: (id: number) => request<ManualFeedResponse>('POST', `/api/pets/${id}/feedings`),

  detections: () => request<Recognition[]>('GET', '/api/detections'),
  recognize: () => request<{ message: string }>('POST', '/api/device/recognize'),
  emailDetection: (id: string) => request<{ message: string }>('POST', `/api/detections/${id}/email`),
  map: () => request<{ data_uri: string; label: string }>('GET', '/api/feeder/map?dataUri=true'),
  // La imagen viaja autenticada desde la API; el contenedor de Blob sigue privado.
  privateImage: (path: string) => {
    if (!/^\/api\/detections\/[a-f0-9-]+\/images\/[0-3]$/i.test(path)) {
      throw new Error('Ruta de imagen no válida');
    }
    return request<{ data_uri: string }>('GET', `${path}?dataUri=true`);
  },

  // Alimentador (Raspberry) vinculado a la cuenta
  device: () => request<{ device: Device | null }>('GET', '/api/device'),
  linkDevice: (device_id: string) => request<Device>('POST', '/api/device', { device_id }),
  unlinkDevice: () => request<unknown>('DELETE', '/api/device'),
  deviceCycles: (limit = 10) => request<Feeding[]>('GET', `/api/device/cycles?limit=${limit}`),
  deviceLevels: (limit = 10) => request<LevelChange[]>('GET', `/api/device/levels?limit=${limit}`),
};
