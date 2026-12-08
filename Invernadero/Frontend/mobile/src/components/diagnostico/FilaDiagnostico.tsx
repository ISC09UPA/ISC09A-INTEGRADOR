import { Card } from '@/components/ui/Card';
import { useTema } from '@/hooks/useTema';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { conSesion } from '../../../services/backendApi';
import { idDiagnostico } from '../../../services/escaneosService';
import type { EscaneoPlanta } from '../../../types';
import { relativo } from '../../../utils/formato';
import { etiquetaOrigen } from './FichaDiagnostico';

/** Lado de la miniatura: fijo, para que la fila no cambie de tamaño mientras carga la foto. */
export const LADO_MINIATURA = 56;

/**
 * Miniatura cuadrada de la foto del diagnóstico (GET /api/Diagnosticos/{id}/imagen con la sesión, en caché de
 * memoria y disco por su cacheKey). Sin foto (diagnósticos de antes de Blob) o si no carga: un ícono de planta.
 */
function Miniatura({ escaneo }: { escaneo: EscaneoPlanta }) {
  const tema = useTema();
  const [fallo, setFallo] = useState(false);
  const foto = escaneo.fotoApi && !fallo ? escaneo.fotoApi : null;
  return (
    <View
      className="items-center justify-center overflow-hidden rounded-xl bg-surface-container-high"
      style={{ width: LADO_MINIATURA, height: LADO_MINIATURA, flexShrink: 0 }}
    >
      {foto ? (
        <Image
          source={conSesion(foto)}
          recyclingKey={foto.cacheKey}
          cachePolicy="memory-disk"
          contentFit="cover"
          transition={120}
          onError={() => setFallo(true)}
          accessibilityLabel={`Foto de ${escaneo.especie}`}
          style={{ width: LADO_MINIATURA, height: LADO_MINIATURA }}
        />
      ) : (
        <MaterialCommunityIcons name="sprout" size={26} color={tema.onSurfaceVariant} testID="miniatura-sin-foto" />
      )}
    </View>
  );
}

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
      <Card className="flex-row items-center justify-between gap-2.5 p-2.5">
        <Miniatura escaneo={escaneo} />
        <View className="min-w-0 flex-col" style={{ flex: 1 }}>
          <Text className="text-title-sm text-on-surface" numberOfLines={1}>
            {escaneo.especie}
          </Text>
          {!!escaneo.nombreCientifico && (
            <Text className="text-body-sm text-on-surface-variant" numberOfLines={1} style={{ fontStyle: 'italic' }}>
              {escaneo.nombreCientifico}
            </Text>
          )}
          <View className="mt-0.5 flex-row flex-wrap items-center gap-1.5">
            {/* Etiqueta: la planta del invernadero o una foto del teléfono (identificar para buscar viveros) */}
            <View className="flex-row items-center gap-1 rounded-full bg-surface-container-high px-2 py-0.5">
              <MaterialCommunityIcons
                name={escaneo.origen === 'raspberry' ? 'greenhouse' : 'cellphone'}
                size={12}
                color={tema.onSurfaceVariant}
              />
              <Text className="text-label-sm text-on-surface-variant">{etiquetaOrigen(escaneo)}</Text>
            </View>
            <Text className="text-label-sm text-on-surface-variant">{relativo(escaneo.fecha)}</Text>
          </View>
        </View>

        <View className="items-end" style={{ flexShrink: 0, maxWidth: '38%' }}>
          <View className="rounded-full bg-primary-container px-2 py-0.5">
            <Text className="text-label-sm font-semibold text-on-primary-container">
              {escaneo.confianzaPct.toFixed(1)}%
            </Text>
          </View>
        </View>
        <MaterialIcons name="chevron-right" size={20} color={tema.onSurfaceVariant} />
      </Card>
    </Pressable>
  );
}
