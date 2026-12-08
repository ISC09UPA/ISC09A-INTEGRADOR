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
import { AppState } from 'react-native';
import {
  analizarToken,
  MENSAJE_TOKEN_VENCIDO,
  tokenVencido,
} from '@/api/token';
import { registrarPush } from '@/api/notificaciones';
import { guardarCache, leerCache, limpiarTodo } from '@/api/almacenLocal';
import { leerColaPendientes, vaciarColaEnMemoria } from '@/api/colaOffline';
import { esErrorDeRed } from '@/api/offline';
import { modoVista, usuarioDemo } from '@/constants/demo';
import type { AuthResponse, FotoAdjunto, Usuario } from '@/types';

interface AuthCtx {
  usuario: Usuario | null;
  cargando: boolean;
  avisoSesion: string;
  iniciarSesion: (email: string, password: string) => Promise<void>;
  iniciarSesionFacial: (foto: FotoAdjunto) => Promise<void>;
  iniciarSesionFacialConLocker: (codigoLocker: string) => Promise<void>;
  registrarse: (nombre: string, email: string, password: string, foto?: FotoAdjunto | null) => Promise<void>;
  /** Acepta un aviso opcional; se ignora cualquier otro argumento (p. ej. el evento de onPress). */
  cerrarSesion: (mensaje?: unknown) => Promise<void>;
  limpiarAviso: () => void;
}

const AuthContext = createContext<AuthCtx | null>(null);
const CLAVE_USUARIO = 'usuario';
const UMBRAL_RENOVACION_MS = 2 * 60 * 60 * 1000;
const INTERVALO_RENOVACION_MS = 15 * 60 * 1000;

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

  const cerrarSesion = useCallback(async (mensaje?: unknown) => {
    await borrarAmbosTokens().catch(() => undefined);
    const pendientes = leerColaPendientes();
    vaciarColaEnMemoria();
    if (mensaje === MENSAJE_TOKEN_VENCIDO) {
      // Vencimiento automático: se conservan las rentas sin enviar y la copia local
      // (guardadas por usuario) para enviarlas cuando el mismo usuario vuelva a entrar.
      setUsuario(null);
      setAvisoSesion(pendientes > 0
        ? `${MENSAJE_TOKEN_VENCIDO} Tienes ${pendientes} renta(s) guardada(s) que se enviarán al entrar.`
        : MENSAJE_TOKEN_VENCIDO);
      return;
    }
    // Cierre manual: los datos guardados y pendientes son del usuario que sale.
    await limpiarTodo();
    setUsuario(null);
    setAvisoSesion(typeof mensaje === 'string' ? mensaje : '');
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

        const actual = await authApi.me();
        void guardarCache(CLAVE_USUARIO, actual, true);
        if (activo) setUsuario(actual);
      } catch (e) {
        // Sin conexión: se conserva la sesión (token aún vigente) con el último usuario
        // conocido, para usar la app con datos guardados.
        const guardado = esErrorDeRed(e) ? await leerCache<Usuario>(CLAVE_USUARIO, true) : null;
        if (guardado) {
          if (activo) setUsuario(guardado.datos);
        } else {
          // /me inválido: sesión no válida, sin mensaje de contraseña.
          await borrarAmbosTokens().catch(() => undefined);
          if (activo) setUsuario(null);
        }
      } finally {
        if (activo) setCargando(false);
      }
    })();

    return () => {
      activo = false;
      setAlExpirarSesion(() => {});
    };
  }, [cerrarSesion]);

  // Renovación de sesión: si el token normal vence en menos de 2 h, se pide uno nuevo
  // (cada 15 min y al volver la app a primer plano). Sin conexión simplemente se reintenta luego.
  useEffect(() => {
    if (modoVista || !usuario) return;

    let enCurso = false;
    const revisar = async () => {
      if (enCurso) return;
      enCurso = true;
      try {
        const token = await leerToken().catch(() => null);
        if (!token) return;
        const { expiraEn, tipo } = analizarToken(token);
        if (tipo !== 'normal' || expiraEn === null) return;
        const restante = expiraEn - Date.now();
        if (restante <= 0 || restante > UMBRAL_RENOVACION_MS) return;
        const r = await authApi.renovar();
        if (r.token) await guardarToken(r.token);
      } catch {
        // Se reintenta en la próxima revisión.
      } finally {
        enCurso = false;
      }
    };

    void revisar();
    const intervalo = setInterval(() => void revisar(), INTERVALO_RENOVACION_MS);
    const sub = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') void revisar();
    });
    return () => {
      clearInterval(intervalo);
      sub.remove();
    };
  }, [usuario]);

  // Notificaciones push: se registra el token del dispositivo al tener sesión.
  useEffect(() => {
    if (modoVista || !usuario) return;
    void registrarPush();
  }, [usuario]);

  const guardar = useCallback(async ({ token, usuario }: AuthResponse) => {
    if (!token || !usuario) throw new Error('La respuesta del servidor no es válida');

    await guardarToken(token);
    // Una nueva sesión normal invalida cualquier validación facial previa.
    await borrarTokenFacial().catch(() => undefined);
    void guardarCache(CLAVE_USUARIO, usuario, true);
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

  const aplicarRespuestaFacial = useCallback(async (respuesta: AuthResponse) => {
    if (!respuesta.token) throw new Error('La respuesta del servidor no es valida');

    await guardarTokenFacial(respuesta.token);

    // Si no hay sesion normal previa (login facial desde la pantalla de acceso),
    // se autentica la interfaz con el usuario devuelto. El token facial queda en
    // su almacen independiente y se usa como token de sesion solo mientras no
    // exista uno normal. Si ya hay sesion normal, se conserva intacta.
    const normalExistente = await leerToken().catch(() => null);
    if (!normalExistente && respuesta.tokenSesion) {
      // Sesion normal (8 h, renovable): la app sigue abierta aunque venza la validacion facial.
      await guardarToken(respuesta.tokenSesion);
    }
    if (!normalExistente) {
      void guardarCache(CLAVE_USUARIO, respuesta.usuario, true);
      setUsuario(respuesta.usuario);
    }
    setAvisoSesion('');
  }, []);

  const iniciarSesionFacial = useCallback(async (foto: FotoAdjunto) => {
    if (modoVista) {
      setAvisoSesion('');
      return;
    }
    const respuesta = await authApi.loginConRostro(foto);
    await aplicarRespuestaFacial(respuesta);
  }, [aplicarRespuestaFacial]);

  const iniciarSesionFacialConLocker = useCallback(async (codigoLocker: string) => {
    if (modoVista) {
      setAvisoSesion('');
      return;
    }
    const respuesta = await authApi.loginConRostroCamaraLocker(codigoLocker);
    await aplicarRespuestaFacial(respuesta);
  }, [aplicarRespuestaFacial]);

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
      iniciarSesionFacialConLocker,
      registrarse,
      cerrarSesion,
      limpiarAviso,
    }}
    >
      {children}
    </AuthContext.Provider>
  );
}
