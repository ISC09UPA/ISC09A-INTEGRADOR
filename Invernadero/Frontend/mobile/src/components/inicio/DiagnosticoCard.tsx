import { Card } from '@/components/ui/Card';
import { useTema } from '@/hooks/useTema';
import { escaneosService } from '@/services';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import type { EscaneoPlanta, EstadoSaludEscaneo } from '../../../types';
import { relativo } from '../../../utils/formato';

const TEXTO_SALUD: Record<EstadoSaludEscaneo, string> = {
  vigorosa_sana: 'Sana',
  observar: 'Observar',
  plaga_detectada: 'Atención',
};

/** Último diagnóstico real (foto de la app o de la cámara de la Raspberry) con la ficha de su especie. */
export function DiagnosticoCard() {
  const tema = useTema();
  const consulta = useQuery({
    queryKey: ['diagnosticos', 'ultimo'],
    queryFn: escaneosService.ultimoDiagnostico,
  });
  const d = consulta.data;

  const color: Record<EstadoSaludEscaneo, string> = {
    vigorosa_sana: tema.primaryContainer,
    observar: tema.tertiaryContainer,
    plaga_detectada: tema.errorContainer,
  };

  return (
    <Card className="gap-2">
      <View className="flex-row items-center gap-2">
        <MaterialIcons name="psychology" size={20} color={tema.primary} />
        <Text className="flex-1 text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
          Último diagnóstico
        </Text>
        {d && (
          <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: color[d.salud] }}>
            <Text className="text-label-sm text-on-surface" style={{ fontWeight: '600' }}>
              {TEXTO_SALUD[d.salud]}
            </Text>
          </View>
        )}
      </View>

      {consulta.isLoading && <Text className="text-body-sm text-on-surface-variant">Consultando…</Text>}

      {consulta.isError && (
        <Pressable onPress={() => void consulta.refetch()} accessibilityRole="button">
          <Text className="text-body-sm text-error">{consulta.error.message} · Toca para reintentar</Text>
        </Pressable>
      )}

      {consulta.isSuccess && !d && (
        <Pressable onPress={() => router.navigate('/camara')} accessibilityRole="button">
          <Text className="text-body-sm text-on-surface-variant">
            Todavía no hay diagnósticos. Toma una foto de la planta en la pestaña Cámara.
          </Text>
        </Pressable>
      )}

      {d && <Detalle d={d} />}
    </Card>
  );
}

function Detalle({ d }: { d: EscaneoPlanta }) {
  const tema = useTema();
  const c = d.condicionesOptimas;
  return (
    <>
      <View>
        <Text className="text-title-md text-on-surface" style={{ fontWeight: '600' }}>
          {d.especie}
          {d.confianzaPct > 0 ? ` · ${d.confianzaPct.toFixed(0)}%` : ''}
        </Text>
        {!!d.nombreCientifico && (
          <Text className="text-body-sm text-on-surface-variant" style={{ fontStyle: 'italic' }}>
            {d.nombreCientifico}
          </Text>
        )}
        <Text className="text-label-sm text-on-surface-variant">
          {d.origen === 'raspberry' ? 'Cámara de la Raspberry' : 'Foto del teléfono'} · {relativo(d.fecha)}
        </Text>
      </View>

      <Text className="text-body-sm text-on-surface">{d.descripcionSalud}</Text>

      {c && (
        <View className="gap-1 rounded-xl bg-surface-container-low p-2">
          <Text className="text-label-md text-on-surface" style={{ fontWeight: '600' }}>
            Ficha de la especie
          </Text>
          {(
            [
              ['water-percent', 'Humedad del sustrato', c.humedadSustrato],
              ['thermometer', 'Temperatura', c.temperatura],
              ['white-balance-sunny', 'Luz', c.fotoperiodo],
              ['watering-can-outline', 'Riego', c.riegoSugerido],
            ] as const
          ).map(([icono, nombre, valor]) => (
            <View key={nombre} className="flex-row items-center gap-1.5">
              <MaterialCommunityIcons name={icono} size={14} color={tema.onSurfaceVariant} />
              <Text className="flex-1 text-body-sm text-on-surface-variant">
                {nombre}: <Text className="text-on-surface">{valor}</Text>
              </Text>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

/** "45% - 60%" de la ficha → texto para la tarjeta de humedad ("Óptimo para Albahaca: 45% - 60%"). */
export function optimoHumedad(d: EscaneoPlanta | null | undefined): string | undefined {
  const rango = d?.condicionesOptimas?.humedadSustrato;
  return rango ? `Óptimo para ${d!.especie}: ${rango}` : undefined;
}
