import {
  createContext, useCallback, useContext, useEffect, useState, type ReactNode,
} from 'react';
import * as authApi from '@/api/authService';
import {
  borrarAmbosTokens,
  borrarTokenFacial,
  guardarToken,
  guardarTokenFacial,
  leerToken,
  leerTokenSesion,
  setAlExpirarSesion,
} from '@/api/client';
import {
  MENSAJE_TOKEN_VENCIDO,
  tokenVencido,
} from '@/api/token';
import { modoVista, usuarioDemo } from '@/constants/demo';
import type { AuthResponse, FotoAdjunto, Usuario } from '@/types';

interface AuthCtx {
  usuario: Usuario | null;
  cargando: boolean;
  avisoSesion: string;
  iniciarSesion: (email: string, password: string) => Promise<void>;
  iniciarSesionFacial: (foto: FotoAdjunto) => Promise<void>;
  registrarse: (nombre: string, email: string, password: string, foto?: FotoAdjunto | null) => Promise<void>;
  cerrarSesion: () => Promise<void>;
  limpiarAviso: () => void;
}

const AuthContext = createContext<AuthCtx | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(modoVista ? usuarioDemo : null);
  const [cargando, setCargando] = useState(!modoVista);
  const [avisoSesion, setAvisoSesion] = useState('');

  const limpiarAviso = useCallback(() => setAvisoSesion(''), []);

  const cerrarSesion = useCallback(async (mensaje = '') => {
    await borrarAmbosTokens().catch(() => undefined);
    setUsuario(null);
    setAvisoSesion(mensaje);
  }, []);

  // Al abrir la app: si hay token guardado, recupera el usuario.
  useEffect(() => {
    setAlExpirarSesion(() => {
      void cerrarSesion(MENSAJE_TOKEN_VENCIDO);
    });

    if (modoVista) {
      return () => setAlExpirarSesion(() => {});
    }

    let activo = true;
    (async () => {
      try {
        const token = await leerTokenSesion();
        if (!token) return;

        if (tokenVencido(token)) {
          await borrarAmbosTokens().catch(() => undefined);
          setAvisoSesion(MENSAJE_TOKEN_VENCIDO);
          return;
        }

        setUsuario(await authApi.me());
      } catch {
        // /me inválido: sesión no válida, sin mensaje de contraseña.
        await borrarAmbosTokens().catch(() => undefined);
        if (activo) setUsuario(null);
      } finally {
        if (activo) setCargando(false);
      }
    })();

    return () => {
      activo = false;
      setAlExpirarSesion(() => {});
    };
  }, [cerrarSesion]);

  const guardar = useCallback(async ({ token, usuario }: AuthResponse) => {
    if (!token || !usuario) throw new Error('La respuesta del servidor no es válida');

    await guardarToken(token);
    // Una nueva sesión normal invalida cualquier validación facial previa.
    await borrarTokenFacial().catch(() => undefined);
    setUsuario(usuario);
    setAvisoSesion('');
  }, []);

  const iniciarSesion = useCallback(async (email: string, password: string) => {
    if (modoVista) {
      setUsuario(usuarioDemo);
      setAvisoSesion('');
      return;
    }
    await guardar(await authApi.login(email, password));
  }, [guardar]);

  const iniciarSesionFacial = useCallback(async (foto: FotoAdjunto) => {
    if (modoVista) {
      setAvisoSesion('');
      return;
    }
    const respuesta = await authApi.loginConRostro(foto);
    if (!respuesta.token) throw new Error('La respuesta del servidor no es válida');

    await guardarTokenFacial(respuesta.token);

    // Si no hay sesión normal previa (login facial desde la pantalla de acceso),
    // se autentica la interfaz con el usuario devuelto. El token facial queda en
    // su almacén independiente y se usa como token de sesión solo mientras no
    // exista uno normal. Si ya hay sesión normal, se conserva intacta.
    const normalExistente = await leerToken().catch(() => null);
    if (!normalExistente) setUsuario(respuesta.usuario);
    setAvisoSesion('');
  }, []);

  const registrarse = useCallback(async (
    nombre: string,
    email: string,
    password: string,
    foto: FotoAdjunto | null = null,
  ) => {
    if (modoVista) {
      setUsuario(usuarioDemo);
      setAvisoSesion('');
      return;
    }
    await guardar(await authApi.registro(nombre, email, password, foto));
  }, [guardar]);

  return (
    <AuthContext.Provider value={{
      usuario,
      cargando,
      avisoSesion,
      iniciarSesion,
      iniciarSesionFacial,
      registrarse,
      cerrarSesion,
      limpiarAviso,
    }}
    >
      {children}
    </AuthContext.Provider>
  );
}
