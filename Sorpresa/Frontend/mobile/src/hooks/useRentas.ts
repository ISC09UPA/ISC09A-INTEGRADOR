import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as rentasApi from '@/api/rentasService';
import { mensajeError } from '@/api/errores';
import { conCache } from '@/api/offline';
import { modoVista } from '@/constants/demo';
import { siempre, useEnVivo } from '@/hooks/useEnVivo';
import type { Renta } from '@/types';

export const MENSAJE_RENTAS_DEMO =
  'El modo demostración no consulta rentas. Desactívalo para trabajar con el backend.';

/** Rentas por página; "Ver más" pide la siguiente. */
export const TAMANO_PAGINA = 20;

export interface DatosRentas {
  rentas: Renta[];
  cargando: boolean;
  error: string;
  /** Datos mostrados desde la copia local por falta de conexión. */
  desdeCache?: boolean;
  guardadoEn?: number | null;
  /** Total de rentas en el backend (para paginación). */
  total?: number;
  hayMas?: boolean;
  cargandoMas?: boolean;
  cargarMas?: () => Promise<void>;
}

type Cargador = (pagina: number, tamano: number) => Promise<rentasApi.PaginaRentas>;

function useListaRentas(
  claveCache: string, cargar: Cargador, habilitado = true,
): DatosRentas & { recargar: () => Promise<void> } {
  const [rentas, setRentas] = useState<Renta[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(!modoVista && habilitado);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState(modoVista ? MENSAJE_RENTAS_DEMO : '');
  const [desdeCache, setDesdeCache] = useState(false);
  const [guardadoEn, setGuardadoEn] = useState<number | null>(null);
  const paginas = useRef(1);

  // Recarga todas las páginas ya vistas (para no "perder" lo que el usuario ya desplegó).
  const recargar = useCallback(async () => {
    if (modoVista || !habilitado) return;

    try {
      setCargando(true);
      const tamano = TAMANO_PAGINA * paginas.current;
      const r = await conCache(claveCache, () => cargar(1, tamano));
      setRentas(r.datos.rentas);
      setTotal(r.datos.total);
      setDesdeCache(r.desdeCache);
      setGuardadoEn(r.guardadoEn);
      setError('');
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }, [claveCache, cargar, habilitado]);

  const cargarMas = useCallback(async () => {
    if (modoVista || !habilitado || cargandoMas) return;
    try {
      setCargandoMas(true);
      const siguiente = paginas.current + 1;
      const r = await cargar(siguiente, TAMANO_PAGINA);
      paginas.current = siguiente;
      setRentas((previas) => {
        const ids = new Set(previas.map((x) => x.id));
        return [...previas, ...r.rentas.filter((x) => !ids.has(x.id))];
      });
      setTotal(r.total);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargandoMas(false);
    }
  }, [cargar, habilitado, cargandoMas]);

  useFocusEffect(useCallback(() => {
    void recargar();
  }, [recargar]));

  // El backend avisa por WebSocket de rentas creadas, finalizadas o excedidas.
  useEnVivo(recargar, { renta: siempre });

  return {
    rentas, cargando, error, desdeCache, guardadoEn, total,
    hayMas: !desdeCache && rentas.length < total, cargandoMas, cargarMas, recargar,
  };
}

export function useRentas() {
  const cargar = useCallback<Cargador>((p, t) => rentasApi.listarMisRentas(p, t), []);
  return useListaRentas('mis-rentas', cargar);
}

export function useRentasActivas(habilitado: boolean) {
  const cargar = useCallback<Cargador>((p, t) => rentasApi.listarActivas(p, t), []);
  return useListaRentas('rentas-activas', cargar, habilitado);
}
