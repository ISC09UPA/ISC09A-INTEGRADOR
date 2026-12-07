import { useEffect, useState } from 'react';
import { obtenerTarifa } from '@/api/rentasService';
import { modoVista } from '@/constants/demo';

/** Igual que el valor predeterminado del backend (RentaService.TarifaPorHoraPredeterminada). */
export const TARIFA_PREDETERMINADA = 15;

/** Tarifa por hora vigente. Mientras carga o sin conexión usa la predeterminada, nunca 0. */
export function useTarifa(): number {
  const [tarifa, setTarifa] = useState(TARIFA_PREDETERMINADA);

  useEffect(() => {
    if (modoVista) return;
    let vigente = true;
    obtenerTarifa()
      .then((t) => {
        if (vigente && Number(t.tarifaPorHora) > 0) setTarifa(Number(t.tarifaPorHora));
      })
      .catch(() => { /* se queda la predeterminada */ });
    return () => { vigente = false; };
  }, []);

  return tarifa;
}
