import { Boton } from '@/components/ui/Botones';
import type { useRegarAhora } from '@/hooks/useTelemetria';
import { RIEGO_MANUAL_ML_DEFECTO } from '../../services/telemetriaService';
import { hapticoExito } from '../../utils/haptico';

interface Props {
  regar: ReturnType<typeof useRegarAhora>;
  plantaId: string;
  operador: string;
  deshabilitado?: boolean;
  className?: string;
}

/** "Regar 180 mL": la Raspberry apaga la bomba cuando el caudalímetro cuenta esos mL. */
export function BotonRegar({ regar, plantaId, operador, deshabilitado, className }: Props) {
  return (
    <Boton
      texto={`Regar ${RIEGO_MANUAL_ML_DEFECTO} mL`}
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
