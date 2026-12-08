
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  CONFIGURACION_INICIAL,
  guardarConfiguracion,
  obtenerConfiguracion,
  type ConfiguracionApp,
} from '../../services/configuracionService';

import {
  fijarPreferenciasAviso,
  sincronizarPush,
} from '../../services/notificacionesServices';
import { useSesion } from '../../store/useSesionStore';
import { fijarHaptico } from '../../utils/haptico';

/** Aplica las preferencias que no son solo visuales (vibración y avisos). */
function aplicarPreferencias(c: ConfiguracionApp): void {
  fijarHaptico(c.vibracion);
  fijarPreferenciasAviso({
    notificaciones: c.notificaciones,
    sonido: c.sonido,
    avisosInternos: c.avisosInternos,
  });
}

interface ConfiguracionContextType {
  config: ConfiguracionApp;
  cargada: boolean;
  actualizar: <K extends keyof ConfiguracionApp>(
    propiedad: K,
    valor: ConfiguracionApp[K],
  ) => Promise<boolean>;
}

const ConfiguracionContext =
  createContext<ConfiguracionContextType | null>(null);

export function ConfiguracionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [config, setConfig] =
    useState<ConfiguracionApp>(CONFIGURACION_INICIAL);

  const configRef = useRef(config);

  const [cargada, setCargada] = useState(false);

  useEffect(() => {
    let activo = true;

    async function cargar() {
      try {
        const preferencias = await obtenerConfiguracion();

        if (!activo) return;

        configRef.current = preferencias;
        setConfig(preferencias);
        aplicarPreferencias(preferencias);
      } catch (error) {
        if (__DEV__) {
          console.error(
            'Error al cargar la configuración:',
            error,
          );
        }

        // Se conservan los valores iniciales.
      } finally {
        if (activo) setCargada(true);
      }
    }

    void cargar();

    return () => {
      activo = false;
    };
  }, []);

  const actualizar = useCallback(
    async <K extends keyof ConfiguracionApp,>(
      propiedad: K,
      valor: ConfiguracionApp[K],
    ): Promise<boolean> => {
      const anterior = configRef.current;

      const nuevaConfiguracion = {
        ...anterior,
        [propiedad]: valor,
      };

      setConfig(nuevaConfiguracion);
      configRef.current = nuevaConfiguracion;
      aplicarPreferencias(nuevaConfiguracion);

      try {
        await guardarConfiguracion(nuevaConfiguracion);
      } catch {
        setConfig(anterior);
        configRef.current = anterior;
        aplicarPreferencias(anterior);
        return false;
      }

      // Apagar "Notificaciones" da de baja el teléfono en el servidor (deja de recibir push
      // aunque la app esté cerrada); encenderlo lo vuelve a registrar.
      if (propiedad === 'notificaciones' && anterior.notificaciones !== nuevaConfiguracion.notificaciones) {
        void sincronizarPush(nuevaConfiguracion.notificaciones, useSesion.getState().usuario?.email);
      }
      return true;
    },
    [],
  );

  return (
    <ConfiguracionContext.Provider
      value={{ config, cargada, actualizar }}
    >
      {children}
    </ConfiguracionContext.Provider>
  );
}

export function useConfiguracion() {
  const contexto = useContext(ConfiguracionContext);

  if (!contexto) {
    throw new Error(
      'useConfiguracion debe utilizarse dentro de ConfiguracionProvider.',
    );
  }

  return contexto;
}
