import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as rentasApi from '@/api/rentasService';
import { mensajeError } from '@/api/errores';
import { modoVista } from '@/constants/demo';
import type { Renta } from '@/types';

export const MENSAJE_RENTAS_DEMO =
  'El modo demostración no consulta rentas. Desactívalo para trabajar con el backend.';

export interface DatosRentas {
  rentas: Renta[];
  cargando: boolean;
  error: string;
}

type Cargador = () => Promise<Renta[]>;

function useListaRentas(cargar: Cargador, habilitado = true): DatosRentas & { recargar: () => Promise<void> } {
  const [rentas, setRentas] = useState<Renta[]>([]);
  const [cargando, setCargando] = useState(!modoVista && habilitado);
  const [error, setError] = useState(modoVista ? MENSAJE_RENTAS_DEMO : '');

  const recargar = useCallback(async () => {
    if (modoVista || !habilitado) return;

    try {
      setCargando(true);
      setRentas(await cargar());
      setError('');
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }, [cargar, habilitado]);

  useFocusEffect(useCallback(() => {
    void recargar();
  }, [recargar]));

  return { rentas, cargando, error, recargar };
}

export function useRentas() {
  const cargar = useCallback(() => rentasApi.listarMisRentas(), []);
  return useListaRentas(cargar);
}

export function useRentasActivas(habilitado: boolean) {
  const cargar = useCallback(() => rentasApi.listarActivas(), []);
  return useListaRentas(cargar, habilitado);
}
