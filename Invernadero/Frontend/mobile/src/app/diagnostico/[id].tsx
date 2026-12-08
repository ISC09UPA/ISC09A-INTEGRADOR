import { FichaDiagnostico } from '@/components/diagnostico/FichaDiagnostico';
import { Columnas } from '@/components/ui/Columnas';
import { ErrorConReintento, Skeleton, Vacio } from '@/components/ui/Estados';
import { estiloContenido, useAcomodo, useBordesSeguros } from '@/hooks/useAcomodo';
import { useTema } from '@/hooks/useTema';
import { escaneosService } from '@/services';
import { MaterialIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { conSesion } from '../../../services/backendApi';

/** Detalle de un diagnóstico del historial (GET /api/Diagnosticos/{id}) con su foto, si se guardó. */
export default function DetalleDiagnostico() {
  const tema = useTema();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const numero = Number.parseInt(id ?? '', 10);
  const bordes = useBordesSeguros();
  const acomodo = useAcomodo(false);

  const consulta = useQuery({
    queryKey: ['diagnosticos', 'detalle', numero],
    queryFn: () => escaneosService.obtenerDiagnostico(numero),
    enabled: Number.isInteger(numero) && numero > 0,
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
        <Text className="text-headline-sm text-on-surface">Diagnóstico</Text>
      </View>

      <ScrollView contentContainerStyle={estiloContenido(acomodo, { abajo: insets.bottom + 24 })}>
        {!(Number.isInteger(numero) && numero > 0) || (consulta.isSuccess && consulta.data === null) ? (
          <Vacio titulo="Diagnóstico no encontrado" descripcion="Puede que se haya borrado. Vuelve al historial." />
        ) : consulta.isLoading ? (
          <Skeleton alto={320} />
        ) : consulta.isError ? (
          <ErrorConReintento mensaje={consulta.error.message} intentarDeNuevo={() => void consulta.refetch()} />
        ) : consulta.data ? (
          // En horizontal: la foto a la izquierda y la ficha a la derecha
          <Columnas>
            {consulta.data.fotoApi && (
              <Image
                source={conSesion(consulta.data.fotoApi)}
                accessibilityLabel="Foto del diagnóstico"
                contentFit="cover"
                style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 16, backgroundColor: tema.surfaceContainer }}
              />
            )}
            <FichaDiagnostico escaneo={consulta.data} titulo="Especie" />
          </Columnas>
        ) : null}
      </ScrollView>
    </View>
  );
}
