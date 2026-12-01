import { MaterialIcons } from '@expo/vector-icons';
import { ActivityIndicator, Text, View } from 'react-native';

import { Boton } from '@/components/ui/Botones';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import type { ResultadoVoz } from '@/voz/envio';
import { formatearDuracion } from '@/voz/formato';
import type { Grabacion } from '@/voz/tipos';
import { Transcripcion } from './Transcripcion';
import { useTema } from '@/hooks/useTema';

interface Props {
  fase: 'sent' | 'processing';
  grabacion: Grabacion | null;
  /** Texto de Azure Speech y lo que hizo la Raspberry (null mientras no hay respuesta). */
  resultado?: ResultadoVoz | null;
  envioSimulado: boolean;
  transcripcionSimulada: boolean;
  onNueva: () => void;
}

export function EstadoEnvio({
  fase,
  grabacion,
  resultado = null,
  envioSimulado,
  transcripcionSimulada,
  onNueva,
}: Props) {
  const tema = useTema();

  if (fase === 'sent') {
    const ejecutado = resultado?.ejecutado ?? false;
    const entendido = resultado?.entendido ?? false;
    const titulo = ejecutado
      ? 'Orden ejecutada'
      : entendido
        ? 'Se entendió, pero no se ejecutó'
        : 'No reconocí una orden';
    const icono = ejecutado ? 'check-circle' : entendido ? 'error-outline' : 'help-outline';
    const colorIcono = ejecutado ? tema.primary : entendido ? tema.error : tema.tertiary;
    const fondoIcono = ejecutado
      ? tema.primaryContainer
      : entendido
        ? tema.errorContainer
        : tema.tertiaryContainer;

    return (
      <View style={{ gap: 16 }}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          <View
            style={{
              width: 84,
              height: 84,
              borderRadius: 42,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: fondoIcono,
            }}
          >
            <MaterialIcons name={icono} size={52} color={colorIcono} />
          </View>
          <Text
            accessibilityLiveRegion="polite"
            style={{ fontSize: 22, fontWeight: '600', textAlign: 'center', color: tema.onSurface }}
          >
            {titulo}
          </Text>
          {resultado?.accion ? <Chip variante={ejecutado ? 'exito' : 'advertencia'} texto={resultado.accion} /> : null}
          {envioSimulado ? (
            <Text style={{ fontSize: 12, textAlign: 'center', color: tema.onSurfaceVariant }}>
              Envío simulado: aún no hay conexión con el backend.
            </Text>
          ) : null}
        </View>

        {resultado?.mensaje ? (
          <Card tono="bajo" style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', letterSpacing: 0.5, color: tema.onSurfaceVariant }}>
              RESPUESTA
            </Text>
            <Text style={{ fontSize: 16, lineHeight: 24, color: tema.onSurface }}>{resultado.mensaje}</Text>
          </Card>
        ) : null}

        <Transcripcion texto={grabacion?.transcripcion ?? ''} simulada={transcripcionSimulada} />

        <Card tono="bajo">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MaterialIcons name="schedule" size={18} color={tema.onSurfaceVariant} />
            <Text style={{ fontSize: 14, color: tema.onSurfaceVariant }}>Duración</Text>
            <Text style={{ fontSize: 14, fontWeight: '600', color: tema.onSurface }}>
              {formatearDuracion(grabacion?.duracionMs ?? 0)}
            </Text>
          </View>
        </Card>

        {/* Salida del estado "enviado": sin este botón el usuario quedaba atrapado. */}
        <Boton variante="secundario" texto="Nueva grabación" onPress={onNueva} accessibilityRole="button" />
      </View>
    );
  }

  return (
    <View style={{ gap: 16 }}>
      <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
        <ActivityIndicator size="large" color={tema.primary} />
        <Text style={{ fontSize: 22, fontWeight: '600', textAlign: 'center', color: tema.onSurface }}>
          Procesando solicitud
        </Text>
        <Text style={{ fontSize: 15, textAlign: 'center', color: tema.onSurfaceVariant }}>
          Transcribiendo con Azure Speech…
        </Text>
      </View>

      <Boton variante="secundario" texto="Nueva grabación" onPress={onNueva} accessibilityRole="button" />
    </View>
  );
}
