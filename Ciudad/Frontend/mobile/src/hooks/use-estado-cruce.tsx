import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { INTERVALO_ESTADO_MS } from '@/constants/api';
import { useSesion } from '@/hooks/use-sesion';
import { apiCruce, mensajeDeError } from '@/services/api-cruce';
import type { EstadoCruceDto, EstadoPublicoDto } from '@/types/cruce';

/** El usuario normal recibe menos datos (sin ESP32 ni modo); se completa con valores neutros. */
function aEstadoCruce(p: EstadoPublicoDto): EstadoCruceDto {
  return {
    modo: p.modo,
    adaptativo: false,
    esp32Conectado: true,
    accesoEnTurno: p.accesoEnTurno,
    fase: p.fase,
    duracionFaseMs: p.duracionFaseMs,
    msTranscurridos: p.msTranscurridos,
    accesos: p.accesos,
    totalVehiculos: p.totalVehiculos,
    accesoAmbulancia: null,
    actualizadoEn: p.actualizadoEn,
  };
}

interface ValorEstadoCruce {
  /** Ultimo estado recibido del backend (null hasta la primera respuesta). */
  estado: EstadoCruceDto | null;
  /** Date.now() del momento en que llego `estado`, para la cuenta regresiva. */
  recibidoEn: number;
  /** false si la ultima consulta al backend fallo. */
  servidorDisponible: boolean;
  error: string | null;
  refrescar: () => Promise<void>;
  /** Para usar el estado que regresan los POST sin esperar a la siguiente consulta. */
  aplicarEstado: (estado: EstadoCruceDto) => void;
  /**
   * Manda un comando mostrando YA el resultado esperado (`prediccion`), sin
   * esperar el viaje a Azure IoT Hub. Cuando el backend contesta se usa el
   * estado real (`estadoDe`, o una consulta nueva); si falla, la pantalla
   * regresa a como estaba y se relanza el error.
   */
  ejecutarComando: <T>(
    prediccion: ((actual: EstadoCruceDto) => EstadoCruceDto) | null,
    accion: () => Promise<T>,
    estadoDe?: (respuesta: T) => EstadoCruceDto | null
  ) => Promise<T>;
}

const ContextoEstadoCruce = createContext<ValorEstadoCruce | null>(null);

export function EstadoCruceProvider({ children }: { children: ReactNode }) {
  // sin sesion = usuario normal: lee /publico/cruce, que no pide token
  const { esCiudadano } = useSesion();
  const [estado, setEstado] = useState<EstadoCruceDto | null>(null);
  const [recibidoEn, setRecibidoEn] = useState(0);
  const [servidorDisponible, setServidorDisponible] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const enCurso = useRef(false);
  const estadoActual = useRef<EstadoCruceDto | null>(null);
  /** Comandos mandados que todavia no contestan. */
  const comandosPendientes = useRef(0);
  /** Sube con cada cambio hecho desde la app: una consulta que salio antes ya viene vieja. */
  const version = useRef(0);

  const mostrar = useCallback((nuevo: EstadoCruceDto) => {
    estadoActual.current = nuevo;
    setEstado(nuevo);
    setRecibidoEn(Date.now());
  }, []);

  const aplicarEstado = useCallback(
    (nuevo: EstadoCruceDto) => {
      version.current += 1;
      mostrar(nuevo);
      setServidorDisponible(true);
      setError(null);
    },
    [mostrar]
  );

  const refrescar = useCallback(async () => {
    if (enCurso.current) return;
    enCurso.current = true;
    const versionAlSalir = version.current;
    try {
      const nuevo = esCiudadano ? aEstadoCruce(await apiCruce.crucePublico()) : await apiCruce.obtenerEstado();
      // mientras un comando va en camino, o si la app cambio algo mientras
      // esta consulta viajaba, esta respuesta borraria lo que ya se muestra
      if (comandosPendientes.current === 0 && version.current === versionAlSalir) {
        mostrar(nuevo);
      }
      setServidorDisponible(true);
      setError(null);
    } catch (e) {
      setServidorDisponible(false);
      setError(mensajeDeError(e));
    } finally {
      enCurso.current = false;
    }
  }, [mostrar, esCiudadano]);

  const ejecutarComando = useCallback(
    async <T,>(
      prediccion: ((actual: EstadoCruceDto) => EstadoCruceDto) | null,
      accion: () => Promise<T>,
      estadoDe?: (respuesta: T) => EstadoCruceDto | null
    ): Promise<T> => {
      const anterior = estadoActual.current;
      comandosPendientes.current += 1;
      version.current += 1;
      if (prediccion && anterior) mostrar(prediccion(anterior));

      let confirmado = false;
      try {
        const respuesta = await accion();
        const real = estadoDe?.(respuesta) ?? null;
        if (real) {
          aplicarEstado(real);
          confirmado = true;
        }
        return respuesta;
      } catch (e) {
        if (anterior) mostrar(anterior);
        throw e;
      } finally {
        comandosPendientes.current -= 1;
        version.current += 1;
        // sin estado en la respuesta (o si fallo): pedir el real enseguida
        if (!confirmado) void refrescar();
      }
    },
    [aplicarEstado, mostrar, refrescar]
  );

  useEffect(() => {
    let intervalo: ReturnType<typeof setInterval> | null = null;

    const iniciar = () => {
      if (intervalo) return;
      void refrescar();
      intervalo = setInterval(() => void refrescar(), INTERVALO_ESTADO_MS);
    };
    const detener = () => {
      if (intervalo) clearInterval(intervalo);
      intervalo = null;
    };

    iniciar();
    // no gastar bateria ni red si la app no esta en pantalla
    const suscripcion = AppState.addEventListener('change', (s) => (s === 'active' ? iniciar() : detener()));

    return () => {
      detener();
      suscripcion.remove();
    };
  }, [refrescar]);

  return (
    <ContextoEstadoCruce.Provider
      value={{ estado, recibidoEn, servidorDisponible, error, refrescar, aplicarEstado, ejecutarComando }}>
      {children}
    </ContextoEstadoCruce.Provider>
  );
}

export function useEstadoCruce(): ValorEstadoCruce {
  const valor = useContext(ContextoEstadoCruce);
  if (!valor) {
    throw new Error('useEstadoCruce debe usarse dentro de <EstadoCruceProvider>.');
  }
  return valor;
}

/** Date.now() que se actualiza solo, para relojes y cuentas regresivas. */
export function useAhora(cadaMs = 250): number {
  // 0 hasta montar: en web el HTML estatico se genera antes y no debe llevar hora
  const [ahora, setAhora] = useState(0);
  useEffect(() => {
    setAhora(Date.now());
    const id = setInterval(() => setAhora(Date.now()), cadaMs);
    return () => clearInterval(id);
  }, [cadaMs]);
  return ahora;
}
