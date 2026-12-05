import { useEffect, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import client, { leerTokenSesion } from '@/api/client';
import { fijarAmbitoCache } from '@/api/almacenLocal';
import { cargarCola, procesarCola } from '@/api/colaOffline';
import { actualizarConexion, alVolverEnLinea, suscribirConexion, leerConexion } from '@/api/conexion';
import { crearRenta } from '@/api/rentasService';
import { iniciarTiempoReal, suscribir } from '@/api/tiempoReal';
import { MENSAJE_TOKEN_VENCIDO } from '@/api/token';
import { useAuth } from '@/context/AuthContext';
import { modoVista } from '@/constants/demo';

const INTERVALO_SALUD_SIN_RED_MS = 4000;

/** Comprueba el backend; el interceptor de axios actualiza enLinea y la latencia. */
const comprobarSalud = () => client.get('/api/salud', { timeout: 3000 }).catch(() => undefined);

/**
 * Mantiene a la app conectada con el backend mientras hay sesión:
 * WebSocket en tiempo real, detección de red, reenvío de la cola sin conexión.
 */
export function ConexionProvider({ children }: { children: ReactNode }) {
  const { usuario, cerrarSesion } = useAuth();
  const usuarioId = usuario?.id ?? null;

  useEffect(() => {
    if (modoVista || usuarioId === null) {
      fijarAmbitoCache(null);
      return undefined;
    }
    fijarAmbitoCache(usuarioId);
    const enviarCola = () => void procesarCola(crearRenta);
    void cargarCola().then(enviarCola);

    const tiempoReal = iniciarTiempoReal({
      obtenerToken: () => leerTokenSesion(),
      alTokenInvalido: () => void cerrarSesion(MENSAJE_TOKEN_VENCIDO),
    });

    const quitar: (() => void)[] = [
      suscribir('conectado', enviarCola),
      alVolverEnLinea(() => {
        enviarCola();
        tiempoReal.reconectarAhora();
      }),
    ];

    // Sin red: sondea /api/salud hasta que el backend vuelva a responder.
    let sondeo: ReturnType<typeof setInterval> | undefined;
    const revisarSondeo = () => {
      const sinRed = !leerConexion().enLinea;
      if (sinRed && !sondeo) sondeo = setInterval(comprobarSalud, INTERVALO_SALUD_SIN_RED_MS);
      if (!sinRed && sondeo) { clearInterval(sondeo); sondeo = undefined; }
    };
    quitar.push(suscribirConexion(revisarSondeo));
    revisarSondeo();

    // Al volver a primer plano el sistema pudo haber cerrado el socket.
    const app = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') {
        void comprobarSalud();
        tiempoReal.reconectarAhora();
      }
    });
    quitar.push(() => app.remove());

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const conRed = () => { void comprobarSalud(); tiempoReal.reconectarAhora(); };
      const sinRed = () => actualizarConexion({ enLinea: false });
      window.addEventListener('online', conRed);
      window.addEventListener('offline', sinRed);
      quitar.push(() => {
        window.removeEventListener('online', conRed);
        window.removeEventListener('offline', sinRed);
      });
    }

    return () => {
      quitar.forEach((fn) => fn());
      if (sondeo) clearInterval(sondeo);
      tiempoReal.detener();
    };
  }, [usuarioId, cerrarSesion]);

  return <>{children}</>;
}
