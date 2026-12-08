import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { listar } from '@/api/lockersService';
import { mensajeError } from '@/api/errores';
import { conCache } from '@/api/offline';
import { siempre, useEnVivo } from '@/hooks/useEnVivo';
import { lockersDemo, modoVista } from '@/constants/demo';
import type { Locker } from '@/types';

export interface DatosLockers {
  lockers: Locker[];
  cargando: boolean;
  error: string;
  /** Datos mostrados desde la copia local por falta de conexión. */
  desdeCache?: boolean;
  guardadoEn?: number | null;
}

export function useLockers() {
  const [lockers, setLockers] = useState<Locker[]>(modoVista ? lockersDemo : []);
  const [cargando, setCargando] = useState(!modoVista);
  const [error, setError] = useState('');
  const [desdeCache, setDesdeCache] = useState(false);
  const [guardadoEn, setGuardadoEn] = useState<number | null>(null);

  const recargar = useCallback(async () => {
    if (modoVista) {
      setLockers(lockersDemo);
      setError('');
      setCargando(false);
      return;
    }

    try {
      setCargando(true);
      const r = await conCache('lockers', () => listar());
      setLockers(r.datos);
      setDesdeCache(r.desdeCache);
      setGuardadoEn(r.guardadoEn);
      setError('');
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }, []);

  // Se actualiza al volver a la pestaña; así una renta creada refleja el locker asignado.
  useFocusEffect(useCallback(() => {
    void recargar();
  }, [recargar]));

  // Cambios de estado de lockers (aperturas, devoluciones, rentas nuevas) llegan por WebSocket.
  useEnVivo(recargar, { locker: siempre, renta: siempre });

  return { lockers, cargando, error, desdeCache, guardadoEn, recargar };
}
