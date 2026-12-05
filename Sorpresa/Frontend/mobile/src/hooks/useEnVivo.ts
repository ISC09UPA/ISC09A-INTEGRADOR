import { useEffect } from 'react';
import { suscribir, type DatosComando, type DatosLocker, type DatosRenta } from '@/api/tiempoReal';
import { modoVista } from '@/constants/demo';

type Filtros = {
  locker?: (d: DatosLocker) => boolean;
  renta?: (d: DatosRenta) => boolean;
  comando?: (d: DatosComando) => boolean;
};

/**
 * Recarga los datos de una pantalla cuando el backend avisa por WebSocket de un cambio
 * relevante, y al (re)conectar (para recuperar lo ocurrido mientras no había conexión).
 * Agrupa avisos seguidos en una sola recarga.
 */
export function useEnVivo(recargar: () => Promise<void> | void, filtros: Filtros) {
  const { locker, renta, comando } = filtros;
  useEffect(() => {
    if (modoVista) return undefined;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const pronto = () => {
      if (temporizador) clearTimeout(temporizador);
      temporizador = setTimeout(() => void recargar(), 250);
    };
    const quitar = [suscribir('conectado', pronto)];
    if (locker) quitar.push(suscribir('locker', (d) => { if (locker(d)) pronto(); }));
    if (renta) quitar.push(suscribir('renta', (d) => { if (renta(d)) pronto(); }));
    if (comando) quitar.push(suscribir('comando', (d) => { if (comando(d)) pronto(); }));
    return () => {
      if (temporizador) clearTimeout(temporizador);
      quitar.forEach((fn) => fn());
    };
  }, [recargar, locker, renta, comando]);
}

export const siempre = () => true;
