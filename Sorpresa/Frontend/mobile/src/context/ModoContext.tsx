import { createContext, useContext, useState, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { modoVista } from '@/constants/demo';

export type Modo = 'usuario' | 'admin';

interface ModoCtx {
  modo: Modo;
  setModo: (m: Modo) => void;
  esAdmin: boolean;
  puedeAlternar: boolean;
}

const ModoContext = createContext<ModoCtx | null>(null);

export function useModo() {
  const ctx = useContext(ModoContext);
  if (!ctx) throw new Error('useModo debe usarse dentro de ModoProvider');
  return ctx;
}

export function ModoProvider({ children }: { children: ReactNode }) {
  const { usuario } = useAuth();
  const esAdmin = usuario?.rol === 'Administrador' || modoVista;
  const puedeAlternar = esAdmin || modoVista;

  return (
    <ModoContextoInterno key={usuario?.id ?? 'sin-sesion'} esAdmin={esAdmin} puedeAlternar={puedeAlternar}>
      {children}
    </ModoContextoInterno>
  );
}

function ModoContextoInterno({
  children, esAdmin, puedeAlternar,
}: { children: ReactNode; esAdmin: boolean; puedeAlternar: boolean }) {
  const [modo, setModoState] = useState<Modo>(esAdmin ? 'admin' : 'usuario');

  const setModo = (m: Modo) => setModoState(puedeAlternar ? m : 'usuario');

  return (
    <ModoContext.Provider value={{ modo, setModo, esAdmin, puedeAlternar }}>
      {children}
    </ModoContext.Provider>
  );
}
