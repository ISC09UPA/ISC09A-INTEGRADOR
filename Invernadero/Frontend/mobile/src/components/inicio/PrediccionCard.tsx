import { Confirmar } from '@/components/Confirmar';
import { Boton } from '@/components/ui/Botones';
import { Card } from '@/components/ui/Card';
import { useAplicarUmbral, useDispositivo, usePrediccion } from '@/hooks/useTelemetria';
import { usePermisos } from '@/hooks/usePermisos';
import { useTema } from '@/hooks/useTema';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MENSAJE_SIN_RED, useSinRed } from '../../../services/offline/conexion';
import { proximoRelativo } from '../../../utils/formato';

/** Predicción del modelo de Azure ML: próximo riego, agua en 24 h, crecimiento y umbral. */
export function PrediccionCard() {
  const tema = useTema();
  const consulta = usePrediccion();
  const dispositivo = useDispositivo();
  const aplicar = useAplicarUmbral();
  const sinRed = useSinRed();
  // El umbral es un ajuste: solo admin (la API responde 403 a operador y visitante)
  const { puedeAjustar } = usePermisos();
  const [confirmar, setConfirmar] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const resultado = consulta.data;
  const umbral =
    resultado?.estado === 'ok' && resultado.prediccion.umbralSugeridoPct != null
      ? Math.round(resultado.prediccion.umbralSugeridoPct)
      : null;
  const umbralActual = dispositivo.data?.humedadMinima;

  return (
    <Card className="gap-2">
      <View className="flex-row items-center gap-2">
        <MaterialCommunityIcons name="brain" size={20} color={tema.primary} />
        <Text className="flex-1 text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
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
          {umbral !== null && (
            <View className="gap-2 rounded-xl bg-surface-container-low p-3">
              <Fila
                etiqueta="Umbral de humedad sugerido"
                valor={`${umbral} %`}
              />
              <Text className="text-[11px] text-on-surface-variant">
                Riego adaptativo: la Raspberry empezará a regar cuando la humedad baje de este valor.
                {umbralActual != null ? ` Hoy riega abajo de ${Math.round(umbralActual)} %.` : ''}
              </Text>
              {puedeAjustar ? (
                <Boton
                  texto={aplicar.isPending ? 'Aplicando…' : 'Aplicar a la Raspberry'}
                  variante="secundario"
                  onPress={() => setConfirmar(true)}
                  cargando={aplicar.isPending}
                  deshabilitado={sinRed || (umbralActual != null && Math.round(umbralActual) === umbral)}
                />
              ) : (
                <Text className="text-[11px] text-on-surface-variant">
                  Solo un administrador puede aplicar el umbral a la Raspberry.
                </Text>
              )}
              {puedeAjustar && sinRed && (
                <Text className="text-[11px] text-on-surface-variant">{MENSAJE_SIN_RED}.</Text>
              )}
              {mensaje && <Text className="text-[11px] text-primary">{mensaje}</Text>}
              {aplicar.error && (
                <Text className="text-[11px] text-error">{aplicar.error.message}</Text>
              )}
            </View>
          )}
        </>
      )}

      <Pressable
        onPress={() => router.push('/mediciones')}
        accessibilityRole="button"
        className="flex-row items-center justify-between pt-1"
      >
        <Text className="text-body-sm text-primary" style={{ fontWeight: '600' }}>
          Registrar medición de la planta
        </Text>
        <MaterialCommunityIcons name="chevron-right" size={18} color={tema.primary} />
      </Pressable>

      {umbral !== null && puedeAjustar && (
        <Confirmar
          visible={confirmar}
          titulo="Aplicar umbral"
          descripcion={`La Raspberry regará cuando la humedad del suelo baje de ${umbral} %. ¿Continuar?`}
          textoConfirmar="Aplicar"
          onCancelar={() => setConfirmar(false)}
          onConfirmar={() => {
            setConfirmar(false);
            setMensaje(null);
            aplicar
              .mutateAsync(umbral)
              .then(setMensaje)
              .catch(() => undefined);
          }}
        />
      )}
    </Card>
  );
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    // La etiqueta y el valor se ajustan en varias líneas en vez de encimarse (columna angosta, letra grande)
    <View className="flex-row items-center justify-between gap-3">
      <Text className="shrink text-body-sm text-on-surface-variant">{etiqueta}</Text>
      <Text className="shrink text-right text-body-md text-on-surface" style={{ fontWeight: '600' }}>
        {valor}
      </Text>
    </View>
  );
}
