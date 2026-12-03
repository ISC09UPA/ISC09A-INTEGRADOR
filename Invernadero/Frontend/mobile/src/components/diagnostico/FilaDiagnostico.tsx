import { Card } from '@/components/ui/Card';
import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { idDiagnostico } from '../../../services/escaneosService';
import type { EscaneoPlanta } from '../../../types';
import { relativo } from '../../../utils/formato';

/** Una fila del historial de diagnósticos; al tocarla abre el detalle (/diagnostico/[id]). */
export function FilaDiagnostico({ escaneo }: { escaneo: EscaneoPlanta }) {
  const tema = useTema();
  const id = idDiagnostico(escaneo);

  return (
    <Pressable
      onPress={() => id !== null && router.push({ pathname: '/diagnostico/[id]', params: { id: String(id) } })}
      disabled={id === null}
      accessibilityRole="button"
      accessibilityLabel={`Ver diagnóstico de ${escaneo.especie}`}
    >
      <Card className="flex-row items-center justify-between gap-2 p-2.5">
        <View className="min-w-0 flex-col" style={{ flex: 1 }}>
          <Text className="text-title-sm text-on-surface" numberOfLines={1}>
            {escaneo.especie}
          </Text>
          {!!escaneo.nombreCientifico && (
            <Text className="text-body-sm text-on-surface-variant" numberOfLines={1} style={{ fontStyle: 'italic' }}>
              {escaneo.nombreCientifico}
            </Text>
          )}
          <Text className="text-label-sm text-on-surface-variant">{relativo(escaneo.fecha)}</Text>
        </View>

        <View className="items-end" style={{ flexShrink: 0, maxWidth: '38%' }}>
          <View className="rounded-full bg-primary-container px-2 py-0.5">
            <Text className="text-label-sm font-semibold text-on-primary-container">
              {escaneo.confianzaPct.toFixed(1)}%
            </Text>
          </View>
          <Text className="mt-1 text-label-sm text-on-surface-variant" numberOfLines={2} style={{ textAlign: 'right' }}>
            {escaneo.origen === 'raspberry' ? 'Cámara de la Raspberry' : 'Foto del teléfono'}
          </Text>
        </View>
        <MaterialIcons name="chevron-right" size={20} color={tema.onSurfaceVariant} />
      </Card>
    </Pressable>
  );
}
