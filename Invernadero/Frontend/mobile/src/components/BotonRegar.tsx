import { Boton } from '@/components/ui/Botones';
import { useRiegosManualesHoy, type useRegarAhora } from '@/hooks/useTelemetria';
import { RIEGO_MANUAL_ML_DEFECTO } from '../../services/telemetriaService';
import { hapticoExito } from '../../utils/haptico';

interface Props {
  regar: ReturnType<typeof useRegarAhora>;
  plantaId: string;
  operador: string;
  deshabilitado?: boolean;
  className?: string;
}

/** Texto del botón: "Regar 180 mL · quedan 1" (sin el conteo si todavía no se sabe). */
export function textoRegar(quedan: number | undefined, aplicando: boolean): string {
  if (aplicando) return 'Aplicando…';
  const base = `Regar ${RIEGO_MANUAL_ML_DEFECTO} mL`;
  return quedan === undefined ? base : `${base} · quedan ${quedan}`;
}

/**
 * "Regar 180 mL": la Raspberry apaga la bomba cuando el caudalímetro cuenta esos mL. Muestra cuántos riegos manuales
 * quedan hoy; con 0 se deja presionar (por si el conteo es de ayer) y la API contesta el mensaje del límite.
 */
export function BotonRegar({ regar, plantaId, operador, deshabilitado, className }: Props) {
  const hoy = useRiegosManualesHoy();
  return (
    <Boton
      texto={textoRegar(hoy.data?.quedan, regar.isPending)}
      onPress={() =>
        void regar
          .mutateAsync({ plantaId, volumenMl: RIEGO_MANUAL_ML_DEFECTO, operador })
          .then(() => hapticoExito())
          .catch(() => undefined)
      }
      deshabilitado={deshabilitado || regar.isPending}
      className={className}
    />
  );
}
