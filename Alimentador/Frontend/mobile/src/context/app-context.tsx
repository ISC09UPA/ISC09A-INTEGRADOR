import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { api, setUnauthorizedHandler, tokenStore } from '@/api';
import type { AuthResponse, Pet, User } from '@/types';

type AppContextValue = {
  booting: boolean;
  user: User | null;
  pets: Pet[];
  activePet: Pet | null;
  setActivePetId: (id: number | null) => void;
  loadPets: () => Promise<Pet[]>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AppContext = createContext<AppContextValue | null>(null);

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp debe usarse dentro de <AppProvider>');
  return ctx;
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [pets, setPets] = useState<Pet[]>([]);
  const [activePetId, setActivePetId] = useState<number | null>(null);

  const loadPets = useCallback(async () => {
    const list = await api.pets();
    setPets(list);
    setActivePetId((cur) => (list.some((p) => p.id === cur) ? cur : (list[0]?.id ?? null)));
    return list;
  }, []);

  const logout = useCallback(async () => {
    await tokenStore.clear();
    setUser(null);
    setPets([]);
    setActivePetId(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    (async () => {
      try {
        if (await tokenStore.get()) {
          setUser(await api.me());
          await loadPets();
        }
      } catch {
        await tokenStore.clear();
      } finally {
        setBooting(false);
      }
    })();
  }, [logout, loadPets]);

  const authenticate = async (fn: () => Promise<AuthResponse>) => {
    const { token, user: u } = await fn();
    await tokenStore.set(token);
    setUser(u);
    await loadPets();
  };

  const value: AppContextValue = {
    booting,
    user,
    pets,
    activePet: pets.find((p) => p.id === activePetId) || null,
    setActivePetId,
    loadPets,
    login: (email, password) => authenticate(() => api.login(email, password)),
    register: (name, email, password) => authenticate(() => api.register(name, email, password)),
    logout,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
