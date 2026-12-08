import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { guardarSesion, leerSesion } from '@/services/almacen-sesion';
import { alPerderSesion, apiCruce, ErrorApi, establecerToken } from '@/services/api-cruce';
import type { RolApp, SesionDto, UsuarioDto } from '@/types/cruce';

interface ValorSesion {
  /** null = sin sesion: es un usuario normal (ciudadano), que no necesita cuenta. */
  usuario: UsuarioDto | null;
  /** Rol efectivo: 'ciudadano' si no hay sesion; si no, el de la cuenta. */
  rol: RolApp;
  /** true = usuario normal sin cuenta: solo ve el cruce y el trafico (/publico). */
  esCiudadano: boolean;
  /** true mientras se lee la sesion guardada al abrir la app. */
  cargando: boolean;
  esAdmin: boolean;
  /** Mensaje para el login cuando la sesion se cerro sola (token vencido). */
  aviso: string | null;
  iniciarSesion: (usuario: string, contrasena: string) => Promise<void>;
  cerrarSesion: () => void;
}

const ContextoSesion = createContext<ValorSesion | null>(null);

/**
 * Quien esta usando la app. Al abrir revisa la sesion guardada con
 * GET /auth/yo (por si el usuario se borro o el token ya no sirve) y, si
 * cualquier peticion responde 401, regresa al login.
 */
export function SesionProvider({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<SesionDto | null>(null);
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState<string | null>(null);

  const aplicar = useCallback((nueva: SesionDto | null) => {
    establecerToken(nueva?.token ?? null);
    setSesion(nueva);
    void guardarSesion(nueva);
  }, []);

  useEffect(() => {
    alPerderSesion(() => {
      aplicar(null);
      setAviso('Tu sesión terminó. Inicia sesión de nuevo.');
    });
    return () => alPerderSesion(null);
  }, [aplicar]);

  useEffect(() => {
    let activo = true;
    (async () => {
      const guardada = await leerSesion();
      if (!guardada) {
        if (activo) setCargando(false);
        return;
      }
      establecerToken(guardada.token);
      try {
        const usuario = await apiCruce.yo();
        if (activo) aplicar({ ...guardada, usuario });
      } catch (e) {
        // sin servidor no se puede revisar: se usa la guardada y el primer 401
        // (si lo hay) la cierra. Si el servidor SI contesto (401), alPerderSesion
        // ya la cerro y no hay que restaurarla.
        if (activo && e instanceof ErrorApi && e.status === null) setSesion(guardada);
      } finally {
        if (activo) setCargando(false);
      }
    })();
    return () => {
      activo = false;
    };
  }, [aplicar]);

  const iniciarSesion = useCallback(
    async (usuario: string, contrasena: string) => {
      const nueva = await apiCruce.iniciarSesion(usuario.trim(), contrasena);
      setAviso(null);
      aplicar(nueva);
    },
    [aplicar]
  );

  const cerrarSesion = useCallback(() => {
    setAviso(null);
    aplicar(null);
  }, [aplicar]);

  const valor = useMemo<ValorSesion>(
    () => ({
      usuario: sesion?.usuario ?? null,
      rol: sesion?.usuario.rol ?? 'ciudadano',
      esCiudadano: !sesion,
      cargando,
      esAdmin: sesion?.usuario.rol === 'administrador',
      aviso,
      iniciarSesion,
      cerrarSesion,
    }),
    [sesion, cargando, aviso, iniciarSesion, cerrarSesion]
  );

  return <ContextoSesion.Provider value={valor}>{children}</ContextoSesion.Provider>;
}

export function useSesion(): ValorSesion {
  const valor = useContext(ContextoSesion);
  if (!valor) throw new Error('useSesion debe usarse dentro de <SesionProvider>');
  return valor;
}

export function textoRol(rol: string): string {
  if (rol === 'administrador') return 'Administrador';
  if (rol === 'operador') return 'Operador';
  return 'Usuario';
}
