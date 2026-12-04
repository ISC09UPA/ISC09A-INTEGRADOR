import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { listar } from '@/api/lockersService';
import { mensajeError } from '@/api/errores';
import { lockersDemo, modoVista } from '@/constants/demo';
import type { Locker } from '@/types';

export interface DatosLockers {
  lockers: Locker[];
  cargando: boolean;
  error: string;
}

export function useLockers() {
  const [lockers, setLockers] = useState<Locker[]>(modoVista ? lockersDemo : []);
  const [cargando, setCargando] = useState(!modoVista);
  const [error, setError] = useState('');

  const recargar = useCallback(async () => {
    if (modoVista) {
      setLockers(lockersDemo);
      setError('');
      setCargando(false);
      return;
    }

    try {
      setCargando(true);
      const datos = await listar();
      setLockers(datos);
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

  return { lockers, cargando, error, recargar };
}
