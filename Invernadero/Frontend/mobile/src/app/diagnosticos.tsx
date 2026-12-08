import { FilaDiagnostico } from '@/components/diagnostico/FilaDiagnostico';
import { ErrorConReintento, Skeleton, Vacio } from '@/components/ui/Estados';
import { useTema } from '@/hooks/useTema';
import { escaneosService } from '@/services';
import { MaterialIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { estiloCentrado, useBordesSeguros } from '@/hooks/useAcomodo';

/** Historial completo de diagnósticos (teléfono y Raspberry), el más reciente primero. */
export default function HistorialDiagnosticos() {
  const tema = useTema();
  const insets = useSafeAreaInsets();
  const bordes = useBordesSeguros();
  const consulta = useQuery({
    queryKey: ['escaneos', 'todos'],
    queryFn: () => escaneosService.listarEscaneos(escaneosService.LIMITE_HISTORIAL_COMPLETO),
  });

  return (
    <View className="flex-1 bg-surface" style={bordes}>
      <View className="flex-row items-center gap-2 px-2 pt-2">
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          className="h-10 w-10 items-center justify-center"
        >
          <MaterialIcons name="arrow-back" size={24} color={tema.onSurface} />
        </Pressable>
        <View className="flex-1">
          <Text className="text-headline-sm text-on-surface">Historial de diagnósticos</Text>
          {consulta.data && (
            <Text className="text-body-sm text-on-surface-variant">{consulta.data.length} diagnósticos</Text>
          )}
        </View>
      </View>

      {consulta.isLoading ? (
        <View className="gap-2 p-4">
          <Skeleton alto={64} />
          <Skeleton alto={64} />
          <Skeleton alto={64} />
        </View>
      ) : consulta.isError ? (
        <View className="p-4">
          <ErrorConReintento mensaje={consulta.error.message} intentarDeNuevo={() => void consulta.refetch()} />
        </View>
      ) : (
        <FlatList
          data={consulta.data ?? []}
          keyExtractor={(e) => e.id}
          renderItem={({ item }) => <FilaDiagnostico escaneo={item} />}
          contentContainerStyle={{ ...estiloCentrado(720), gap: 8, padding: 16, paddingBottom: insets.bottom + 24 }}
          onRefresh={() => void consulta.refetch()}
          refreshing={consulta.isRefetching}
          ListEmptyComponent={
            <Vacio titulo="Sin diagnósticos aún" descripcion="Toma una foto en Cámara para identificar tu primera planta." />
          }
        />
      )}
    </View>
  );
}
