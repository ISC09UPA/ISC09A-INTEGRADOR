import * as SecureStore from 'expo-secure-store';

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
  User,
} from '@/types';

const TOKEN_KEY = 'petfeeder_token';

export const tokenStore = {
  get: () => SecureStore.getItemAsync(TOKEN_KEY),
  set: (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t),
  clear: () => SecureStore.deleteItemAsync(TOKEN_KEY),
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
    throw new Error(data.error || 'Ocurrió un error');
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

  // Alimentador (Raspberry) vinculado a la cuenta
  device: () => request<{ device: Device | null }>('GET', '/api/device'),
  linkDevice: (device_id: string) => request<Device>('POST', '/api/device', { device_id }),
  unlinkDevice: () => request<unknown>('DELETE', '/api/device'),
  deviceCycles: (limit = 10) => request<Feeding[]>('GET', `/api/device/cycles?limit=${limit}`),
  deviceLevels: (limit = 10) => request<LevelChange[]>('GET', `/api/device/levels?limit=${limit}`),
};
