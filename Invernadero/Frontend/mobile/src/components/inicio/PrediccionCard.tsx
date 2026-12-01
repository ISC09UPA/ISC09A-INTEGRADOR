import { Card } from '@/components/ui/Card';
import { usePrediccion } from '@/hooks/useTelemetria';
import { useTema } from '@/hooks/useTema';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { proximoRelativo } from '../../../utils/formato';

/** Predicción del modelo de Azure ML: próximo riego, agua en 24 h, crecimiento y umbral. */
export function PrediccionCard() {
  const tema = useTema();
  const consulta = usePrediccion();
  const resultado = consulta.data;

  return (
    <Card className="gap-2">
      <View className="flex-row items-center gap-2">
        <MaterialCommunityIcons name="brain" size={20} color={tema.primary} />
        <Text className="text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
          Predicción (Azure ML)
        </Text>
      </View>

      {consulta.isLoading && (
        <Text className="text-body-sm text-on-surface-variant">Consultando el modelo…</Text>
      )}

      {consulta.isError && (
        <Pressable onPress={() => void consulta.refetch()} accessibilityRole="button">
          <Text className="text-body-sm text-error">
            {consulta.error.message} · Toca para reintentar
          </Text>
        </Pressable>
      )}

      {resultado && resultado.estado !== 'ok' && (
        <Text className="text-body-sm text-on-surface-variant">{resultado.mensaje}</Text>
      )}

      {resultado?.estado === 'ok' && (
        <>
          {resultado.prediccion.fuente === 'demostracion' && (
            <Text className="text-[11px] text-tertiary">
              Predicción con datos de demostración
            </Text>
          )}
          <Fila
            etiqueta="Próximo riego"
            valor={
              resultado.prediccion.momentoProximoRiego
                ? proximoRelativo(resultado.prediccion.momentoProximoRiego)
                : `En ${resultado.prediccion.horasHastaProximoRiego.toFixed(1)} h`
            }
          />
          <Fila
            etiqueta="Agua en 24 h"
            valor={`${Math.round(resultado.prediccion.aguaEstimada24hMl)} mL`}
          />
          <Fila
            etiqueta={`Crecimiento en ${resultado.prediccion.horizonteDias} días`}
            valor={`+${resultado.prediccion.crecimientoEstimadoCm.toFixed(1)} cm · ${resultado.prediccion.hojasNuevasEstimadas.toFixed(0)} hojas`}
          />
          {resultado.prediccion.umbralSugeridoPct != null && (
            <Fila
              etiqueta="Umbral de humedad sugerido"
              valor={`${Math.round(resultado.prediccion.umbralSugeridoPct)} %`}
            />
          )}
        </>
      )}
    </Card>
  );
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <View className="flex-row items-center justify-between">
      <Text className="text-body-sm text-on-surface-variant">{etiqueta}</Text>
      <Text className="text-body-md text-on-surface" style={{ fontWeight: '600' }}>
        {valor}
      </Text>
    </View>
  );
}
