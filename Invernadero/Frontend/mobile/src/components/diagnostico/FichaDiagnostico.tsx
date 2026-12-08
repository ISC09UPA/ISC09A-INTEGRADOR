import { Card } from '@/components/ui/Card';
import { useTema } from '@/hooks/useTema';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import type { EscaneoPlanta, EstadoSaludEscaneo } from '../../../types';
import { relativo, urlImagenSegura } from '../../../utils/formato';

const ICONO_SALUD: Record<EstadoSaludEscaneo, keyof typeof MaterialCommunityIcons.glyphMap> = {
  vigorosa_sana: 'leaf',
  observar: 'eye-outline',
  plaga_detectada: 'alert-circle-outline',
};

/** Hay condiciones reales (no undefined ni "—"). */
function tieneCondiciones(c: EscaneoPlanta['condicionesOptimas']): c is NonNullable<EscaneoPlanta['condicionesOptimas']> {
  return !!c && Object.values(c).some((v) => v && v.trim() !== '—');
}

/** De dónde vino la foto: la cámara de la Raspberry (la planta del invernadero) o el teléfono. */
export function etiquetaOrigen(e: Pick<EscaneoPlanta, 'origen'>): string {
  return e.origen === 'raspberry' ? 'Cámara del invernadero' : 'Foto del teléfono';
}

/** De dónde vino la foto y cuándo ("Foto del teléfono · Hace 5 min"). */
export function textoOrigen(e: EscaneoPlanta): string {
  return `${etiquetaOrigen(e)} · ${relativo(e.fecha)}`;
}

/**
 * Ficha completa de un diagnóstico: la que sale al identificar y en el detalle del historial.
 * Especie, nombre científico, certeza, salud, condiciones óptimas, perfil agronómico, origen, fecha y viveros.
 */
export function FichaDiagnostico({ escaneo, titulo = 'Especie identificada' }: { escaneo: EscaneoPlanta; titulo?: string }) {
  const tema = useTema();
  const imagen = urlImagenSegura(escaneo.imagenUrl);
  const condiciones = tieneCondiciones(escaneo.condicionesOptimas) ? escaneo.condicionesOptimas : undefined;
  const saludColor: Record<EstadoSaludEscaneo, string> = {
    vigorosa_sana: tema.primaryContainer,
    observar: tema.tertiaryContainer,
    plaga_detectada: tema.errorContainer,
  };

  return (
    <Card className="gap-3">
      {/* Encabezado: foto (si hay) + especie + certeza */}
      <View className="flex-row items-center gap-3">
        {imagen && (
          <Image source={{ uri: imagen }} style={{ width: 64, height: 64, borderRadius: 12, flexShrink: 0 }} />
        )}
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-label-sm font-semibold uppercase text-primary">{titulo}</Text>
          <Text className="text-title-lg text-on-surface" numberOfLines={2}>
            {escaneo.especie}
          </Text>
          {!!escaneo.nombreCientifico && (
            <Text className="text-body-sm text-on-surface-variant" style={{ fontStyle: 'italic' }} numberOfLines={1}>
              {escaneo.nombreCientifico}
            </Text>
          )}
          <View className="flex-row flex-wrap items-center gap-2">
            <View className="self-start rounded-full bg-primary-container px-2.5 py-1">
              <Text className="text-label-sm font-semibold text-on-primary-container">
                {escaneo.confianzaPct.toFixed(1)}% Certeza
              </Text>
            </View>
            <Text className="text-label-sm text-on-surface-variant">{textoOrigen(escaneo)}</Text>
          </View>
        </View>
      </View>

      {/* Estado de salud */}
      <View className="flex-row items-start gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: saludColor[escaneo.salud] }}>
        <MaterialCommunityIcons name={ICONO_SALUD[escaneo.salud]} size={18} color={tema.onSurface} />
        <Text className="flex-1 text-body-sm text-on-surface">{escaneo.descripcionSalud}</Text>
      </View>

      {/* Condiciones óptimas: solo si hay ficha de la especie */}
      {condiciones && (
        <>
          <Text className="text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
            Condiciones óptimas de cultivo
          </Text>
          <View className="flex-row gap-2">
            <Dato etiqueta="Sustrato" valor={condiciones.humedadSustrato} clase="text-secondary" />
            <Dato etiqueta="Térmico" valor={condiciones.temperatura} clase="text-tertiary" />
          </View>
          <View className="flex-row gap-2">
            <Dato etiqueta="Fotoperiodo" valor={condiciones.fotoperiodo} clase="text-tertiary" />
            <Dato etiqueta="Riego" valor={condiciones.riegoSugerido} clase="text-secondary" />
          </View>
        </>
      )}

      {!!escaneo.perfilAgronomico && (
        <View className="rounded-xl bg-surface-container-low p-2">
          <Text className="text-label-md font-semibold text-on-surface">Perfil Agronómico</Text>
          <Text className="text-body-sm text-on-surface-variant">{escaneo.perfilAgronomico}</Text>
        </View>
      )}

      <Pressable
        onPress={() => router.push({ pathname: '/vivero-mapa', params: { especie: escaneo.especie } })}
        className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-xl bg-surface-container py-2.5"
        accessibilityRole="button"
      >
        <MaterialCommunityIcons name="map-marker-radius" size={18} color={tema.onSurface} />
        <Text className="text-label-lg text-on-surface">Dónde conseguirla</Text>
      </Pressable>
    </Card>
  );
}

function Dato({ etiqueta, valor, clase }: { etiqueta: string; valor: string; clase: string }) {
  return (
    <View className="flex-1 gap-1 rounded-xl bg-surface-container-low p-2">
      <Text className={`text-label-sm font-semibold ${clase}`}>{etiqueta}</Text>
      <Text className="text-title-sm text-on-surface">{valor}</Text>
    </View>
  );
}
