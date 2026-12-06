import NurseryMap from '@/components/mapa/NurseryMap';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, Linking, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAcomodo, useBordesSeguros } from '@/hooks/useAcomodo';
import { viverosService } from '../../services';
import { RADIO_KM, urlComoLlegar } from '../../services/viverosService';
import { ErrorConReintento } from '../components/ui/Estados';
import { useTema } from '@/hooks/useTema';

/**
 * Viveros reales cerca del usuario (Azure Maps) para conseguir la especie detectada en la foto.
 * Se abre desde la cámara con ?especie=Albahaca.
 */
export default function ViveroMapa() {
  const tema = useTema();
  const insets = useSafeAreaInsets();
  const bordes = useBordesSeguros();
  // En horizontal el mapa va a la izquierda con toda la altura y la lista a la derecha
  const { horizontal } = useAcomodo(false);
  const { especie } = useLocalSearchParams<{ especie?: string }>();
  const [seleccionado, setSeleccionado] = useState<string | null>(null);

  const datos = useQuery({
    queryKey: ['viveros', especie ?? null],
    queryFn: () => viverosService.listarViverosCercanos(especie ?? null),
    staleTime: 10 * 60_000,
  });

  const titulo = especie ? `Viveros cerca para: ${especie}` : 'Viveros cercanos';

  const encabezado = (
    <View className="h-16 flex-row items-center gap-2 px-gutter-mobile pt-2">
      <Pressable
        onPress={() => router.back()}
        className="h-10 w-10 items-center justify-center rounded-full bg-surface-container-low"
        accessibilityRole="button"
        accessibilityLabel="Cerrar"
      >
        <MaterialIcons name="close" size={20} color={tema.onSurface} />
      </Pressable>
      <View className="flex-1 flex-col">
        <Text className="text-title-md text-on-surface" style={{ fontWeight: '600' }} numberOfLines={1}>
          {titulo}
        </Text>
        <Text className="text-body-sm text-on-surface-variant" numberOfLines={1}>
          {datos.data && !datos.data.ubicacionReal
            ? `Sin permiso de ubicación: Aguascalientes centro · ${RADIO_KM} km`
            : `Viveros y centros de jardinería a ${RADIO_KM} km`}
        </Text>
      </View>
    </View>
  );

  if (datos.isError) {
    return (
      <View className="flex-1 bg-surface" style={bordes}>
        {encabezado}
        <View className="flex-1 items-center justify-center px-6">
          <ErrorConReintento
            mensaje={datos.error instanceof Error ? datos.error.message : 'No se pudieron cargar los viveros.'}
            intentarDeNuevo={() => void datos.refetch()}
          />
        </View>
      </View>
    );
  }

  if (datos.isLoading || !datos.data) {
    return (
      <View className="flex-1 bg-surface" style={bordes}>
        {encabezado}
        <View className="flex-1 items-center justify-center">
          <Text className="text-body-md text-on-surface-variant">Buscando viveros cercanos…</Text>
        </View>
      </View>
    );
  }

  const { usuario, viveros } = datos.data;

  return (
    <View className="flex-1 bg-surface" style={bordes}>
      {encabezado}

      <View style={{ flex: 1, flexDirection: horizontal ? 'row' : 'column' }}>
        <View
          className="mx-gutter-mobile overflow-hidden rounded-2xl"
          style={horizontal ? { flex: 1, marginBottom: 12 + insets.bottom } : { height: 260 }}
        >
          <NurseryMap
            usuario={usuario}
            viveros={viveros}
            seleccionado={seleccionado}
            onSeleccionar={setSeleccionado}
          />
        </View>

        <FlatList
          className={horizontal ? 'flex-1 pr-gutter-mobile' : 'flex-1 px-gutter-mobile pt-3'}
          contentContainerStyle={{ paddingBottom: 24 + insets.bottom, gap: 8 }}
          data={viveros}
          keyExtractor={(v) => v.id}
          ListEmptyComponent={
            <Text className="py-6 text-center text-body-md text-on-surface-variant">
              No se encontraron viveros a {RADIO_KM} km.
            </Text>
          }
          renderItem={({ item }) => {
            const activo = item.id === seleccionado;
            return (
              <Pressable
                onPress={() => setSeleccionado(item.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: activo }}
                className="rounded-xl bg-surface-container-lowest p-3 shadow-sm"
                style={activo ? { borderWidth: 2, borderColor: tema.primary } : undefined}
              >
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="flex-1 text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
                    {item.nombre}
                  </Text>
                  <Text className="text-label-md font-semibold text-primary">{item.distanciaKm} km</Text>
                </View>

                {item.direccion ? (
                  <Text className="mt-0.5 text-body-sm text-on-surface-variant">{item.direccion}</Text>
                ) : null}

                <View className="mt-2 flex-row gap-2">
                  <Pressable
                    onPress={() => void Linking.openURL(urlComoLlegar(item))}
                    accessibilityRole="link"
                    className="min-h-[40px] flex-1 flex-row items-center justify-center gap-1 rounded-full bg-primary px-3"
                  >
                    <MaterialCommunityIcons name="directions" size={18} color={tema.onPrimary} />
                    <Text className="text-label-lg text-on-primary">Cómo llegar</Text>
                  </Pressable>
                  {item.telefono ? (
                    <Pressable
                      onPress={() => void Linking.openURL(`tel:${item.telefono!.replace(/\s/g, '')}`)}
                      accessibilityRole="link"
                      accessibilityLabel={`Llamar a ${item.nombre}`}
                      className="min-h-[40px] flex-1 flex-row items-center justify-center gap-1 rounded-full bg-surface-container px-3"
                    >
                      <MaterialIcons name="call" size={18} color={tema.onSurface} />
                      <Text className="text-label-lg text-on-surface">Llamar</Text>
                    </Pressable>
                  ) : null}
                </View>
              </Pressable>
            );
          }}
        />
      </View>
    </View>
  );
}
