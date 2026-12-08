import { ErrorConReintento, Skeleton, Vacio } from '@/components/ui/Estados';
import { usePermisos } from '@/hooks/usePermisos';
import { useTema } from '@/hooks/useTema';
import { bitacoraService } from '@/services';
import { MaterialIcons } from '@expo/vector-icons';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { estiloCentrado, useBordesSeguros } from '@/hooks/useAcomodo';
import type { EntradaBitacora } from '../../../services/bitacoraService';
import { relativo } from '../../../utils/formato';

const {
  hayMas,
  listarBitacora,
  nombreAccion,
  nombreResultado,
  tonoResultado,
} = bitacoraService;

function Fila({ e }: { e: EntradaBitacora }) {
  const tema = useTema();
  const tono = tonoResultado(e.resultado);
  const color = tono === 'ok' ? tema.primary : tono === 'error' ? tema.error : tema.tertiary;
  const fecha = new Date(e.fechaHora);

  return (
    <View className="gap-1 rounded-xl bg-surface-container-lowest p-space-md">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 flex-row items-center gap-2">
          <MaterialIcons name={e.origen === 'voz' ? 'mic' : 'touch-app'} size={18} color={tema.onSurfaceVariant} />
          <Text className="flex-1 text-title-sm text-on-surface" numberOfLines={1}>
            {nombreAccion(e.accion)}
            {e.parametros ? <Text className="text-body-sm text-on-surface-variant"> · {e.parametros}</Text> : null}
          </Text>
        </View>
        <Text className="text-label-sm" style={{ color, fontWeight: '600' }}>
          {nombreResultado(e.resultado)}
        </Text>
      </View>
      <Text className="text-label-sm text-on-surface-variant">
        {e.usuario ?? 'Desconocido'}
        {e.rol ? ` (${e.rol})` : ''} ·{' '}
        {Number.isNaN(fecha.getTime())
          ? '—'
          : `${fecha.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })} · ${relativo(e.fechaHora)}`}
      </Text>
      {e.mensaje ? <Text className="text-body-sm text-on-surface-variant">{e.mensaje}</Text> : null}
    </View>
  );
}

/** Bitácora de comandos (solo admin): quién mandó qué, por botón o voz, y si se ejecutó o se rechazó. */
export default function Bitacora() {
  const tema = useTema();
  const insets = useSafeAreaInsets();
  const bordes = useBordesSeguros();
  const { esAdmin } = usePermisos();

  const consulta = useInfiniteQuery({
    queryKey: ['bitacora'],
    queryFn: ({ pageParam }) => listarBitacora(pageParam),
    initialPageParam: 1,
    getNextPageParam: (ultima) => (hayMas(ultima) ? ultima.pagina + 1 : undefined),
    enabled: esAdmin,
  });

  const elementos = consulta.data?.pages.flatMap((p) => p.elementos) ?? [];

  const encabezado = (
    <View className="flex-row items-center gap-2 px-2 pb-2 pt-2">
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="Cerrar"
        className="h-10 w-10 items-center justify-center"
      >
        <MaterialIcons name="close" size={24} color={tema.onSurface} />
      </Pressable>
      <View className="flex-1">
        <Text className="text-headline-sm text-on-surface">Bitácora de comandos</Text>
        <Text className="text-body-sm text-on-surface-variant">
          {consulta.data ? `${consulta.data.pages[0]?.total ?? 0} registros · ` : ''}incluye los rechazados
        </Text>
      </View>
    </View>
  );

  if (!esAdmin) {
    return (
      <View className="flex-1 bg-surface" style={bordes}>
        {encabezado}
        <Vacio titulo="Solo administradores" descripcion="La bitácora de comandos es solo para el rol admin." />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-surface" style={bordes}>
      {encabezado}
      {consulta.isLoading ? (
        <View className="gap-2 p-space-md">
          <Skeleton alto={64} />
          <Skeleton alto={64} />
          <Skeleton alto={64} />
        </View>
      ) : consulta.isError ? (
        <View className="p-space-md">
          <ErrorConReintento mensaje={consulta.error.message} intentarDeNuevo={() => void consulta.refetch()} />
        </View>
      ) : elementos.length === 0 ? (
        <Vacio titulo="Sin comandos todavía" descripcion="Aquí aparecen los comandos que manden desde la app o por voz." />
      ) : (
        <FlatList
          data={elementos}
          keyExtractor={(e) => String(e.id)}
          renderItem={({ item }) => <Fila e={item} />}
          contentContainerStyle={{ ...estiloCentrado(720), gap: 8, padding: 16, paddingBottom: insets.bottom + 24 }}
          onRefresh={() => void consulta.refetch()}
          refreshing={consulta.isRefetching && !consulta.isFetchingNextPage}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (consulta.hasNextPage && !consulta.isFetchingNextPage) void consulta.fetchNextPage();
          }}
          ListFooterComponent={
            consulta.isFetchingNextPage ? <ActivityIndicator color={tema.primary} /> : undefined
          }
        />
      )}
    </View>
  );
}
