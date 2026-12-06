import { ErrorConReintento, Vacio } from '@/components/ui/Estados';
import { notificacionesService } from '@/services';
import { MaterialIcons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { AppState, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { ESPACIO_FINAL_PESTANAS, estiloCentrado, useBordesSeguros } from '@/hooks/useAcomodo';
import { enviarOEncolar, estaSinRed } from '../../../services/offline';
import { useSesion } from '../../../store/useSesionStore';
import type { NotificacionApp, TipoNotificacion } from '../../../types';
import { relativo } from '../../../utils/formato';
import { hapticoExito, hapticoToque } from '../../../utils/haptico';
import { useTema } from '@/hooks/useTema';

type NombreIcono = ComponentProps<typeof MaterialIcons>['name'];

/** Respaldo por si el push no llega: la lista se vuelve a pedir cada 15 s. */
const INTERVALO_ALERTAS_MS = 15_000;

export default function Notificaciones() {
  const tema = useTema();
  const bordes = useBordesSeguros();

  const ICONO_TIPO: Record<
    TipoNotificacion,
    { icono: NombreIcono; fondo: string; color: string }
  > = {
    deposito_vacio: {
      icono: 'warning',
      fondo: tema.errorContainer,
      color: tema.onErrorContainer,
    },
    estres_hidrico: {
      icono: 'water-drop',
      fondo: tema.secondaryContainer,
      color: tema.onSecondaryContainer,
    },
    temperatura_alta: {
      icono: 'device-thermostat',
      fondo: tema.tertiaryContainer,
      color: tema.onTertiaryContainer,
    },
    enfermedad_detectada: {
      icono: 'bug-report',
      fondo: tema.tertiaryContainer,
      color: tema.onTertiaryContainer,
    },
    riego_realizado: {
      icono: 'check-circle',
      fondo: tema.primaryContainer,
      color: tema.onPrimaryContainer,
    },
    dispositivo_desconectado: {
      icono: 'cloud-off',
      fondo: tema.surfaceContainerHigh,
      color: tema.onSurfaceVariant,
    },
  };

  const { usuario } = useSesion();
  const consultas = useQueryClient();

  const iniciales = (usuario?.nombre ?? 'US').slice(0, 2).toUpperCase();

  /** Sin conexión se marca aquí mismo y se manda a la API al volver la red (cola). */
  function marcarLeidas(id?: string) {
    void enviarOEncolar(
      id ? { tipo: 'alerta_leida', datos: { id } } : { tipo: 'alertas_leidas', datos: {} },
      () => (id ? notificacionesService.marcarLeida(id) : notificacionesService.marcarTodasLeidas()),
    )
      .then((resultado) => {
        if (resultado.estado !== 'en_cola') return;
        consultas.setQueryData<NotificacionApp[]>(['notificaciones'], (actual) =>
          actual?.map((n) => (!id || n.id === id ? { ...n, leida: true } : n)),
        );
      })
      .catch(() => {})
      .finally(() => {
        if (!estaSinRed()) void consultas.invalidateQueries({ queryKey: ['notificaciones'] });
      });
  }

  const lista = useQuery({
    queryKey: ['notificaciones'],
    queryFn: notificacionesService.listarNotificaciones,
    refetchInterval: INTERVALO_ALERTAS_MS,
  });

  // null = todavía consultando el permiso (evita mostrar "pendiente" por un instante).
  const [permiso, setPermiso] = useState<notificacionesService.EstadoPermisos | null>(null);

  // Consulta el permiso al abrir y cada vez que se vuelve a la app
  // (p. ej. tras activarlo desde los ajustes del sistema).
  useEffect(() => {
    const actualizar = () => {
      void notificacionesService.consultarPermisos().then(setPermiso);
    };
    actualizar();
    const suscripcion = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') actualizar();
    });
    return () => suscripcion.remove();
  }, []);

  const noLeidas = useMemo(
    () => (lista.data ?? []).filter((n) => !n.leida).length,
    [lista.data]
  );

  function pedirPermiso() {
    void notificacionesService.solicitarPermisos().then((estado) => {
      setPermiso(estado);
      void notificacionesService.inicializarCanal();

      if (estado === 'granted') {
        hapticoExito();
        // Con el permiso ya concedido se registra el teléfono para recibir los push
        void notificacionesService.registrarPush(usuario?.email);
      }

      void consultas.invalidateQueries({ queryKey: ['notificaciones'] });
    });
  }

  function volver() {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/inicio');
  }

  const concedido = permiso === 'granted';
  const denegado = permiso === 'denied';

  return (
    <View className="flex-1 bg-surface" style={bordes}>
      {/* Encabezado (respeta el área segura: esta pantalla no usa el header de las pestañas) */}
      <View
        className="flex-row items-center justify-between gap-2 px-gutter-mobile"
        style={{ height: 64 }}
      >
        <View className="min-w-0 flex-1 flex-row items-center gap-2">
          <Pressable
            onPress={volver}
            accessibilityRole="button"
            accessibilityLabel="Volver"
            className="h-10 w-10 items-center justify-center rounded-full bg-surface-container-low"
          >
            <MaterialIcons
              name="arrow-back"
              size={22}
              color={tema.onSurface}
            />
          </Pressable>

          <View className="min-w-0 flex-1">
            <Text className="text-headline-sm font-bold text-on-surface">
              Notificaciones
            </Text>

            <Text className="text-label-sm text-on-surface-variant">
              {lista.data
                ? `${noLeidas} sin leer de ${lista.data.length}`
                : 'Sincronizando…'}
            </Text>
          </View>
        </View>

        <View className="h-10 w-10 items-center justify-center rounded-full bg-primary">
          <Text className="text-[13px] font-semibold text-on-primary">
            {iniciales}
          </Text>
        </View>
      </View>

      <ScrollView
        // Centrado con ancho máximo; al final, espacio para el botón del micrófono
        contentContainerStyle={{ ...estiloCentrado(), paddingBottom: ESPACIO_FINAL_PESTANAS }}
        showsVerticalScrollIndicator={false}
      >
        {/* Estado de permisos */}
        {permiso !== null && (
          <View className="px-gutter-mobile pb-2">
            <View
              className={`rounded-xl p-3 ${
                concedido
                  ? 'bg-primary-container'
                  : 'bg-surface-container-lowest shadow-sm'
              }`}
            >
              <View className="flex-row items-center gap-2">
                <MaterialIcons
                  name={concedido ? 'notifications-active' : 'notifications-off'}
                  size={22}
                  color={concedido ? tema.onPrimaryContainer : tema.onSurfaceVariant}
                />

                <View className="flex-1">
                  <Text
                    className={`text-title-sm font-semibold ${
                      concedido ? 'text-on-primary-container' : 'text-on-surface'
                    }`}
                  >
                    {concedido
                      ? 'Permisos concedidos'
                      : denegado
                        ? 'Permisos desactivados'
                        : 'Permisos pendientes'}
                  </Text>

                  <Text
                    className={`text-body-sm ${
                      concedido ? 'text-on-primary-container' : 'text-on-surface-variant'
                    }`}
                  >
                    {concedido
                      ? 'Recibirás las alertas del invernadero: sin agua, humedad baja, temperatura alta, riegos y desconexión.'
                      : denegado
                        ? 'Los permisos están bloqueados. Actívalos desde los ajustes del sistema.'
                        : 'Activa los permisos para recibir las alertas del invernadero (sin agua, temperatura, riegos…).'}
                  </Text>
                </View>

                {!concedido && (
                  <Pressable
                    onPress={denegado ? () => void Linking.openSettings() : pedirPermiso}
                    className="min-h-[44px] justify-center rounded-xl bg-primary px-3 py-2.5"
                    accessibilityRole="button"
                    accessibilityLabel={
                      denegado
                        ? 'Abrir ajustes para activar las notificaciones'
                        : 'Activar permisos de notificación'
                    }
                  >
                    <Text className="text-label-md font-semibold text-on-primary">
                      {denegado ? 'Ajustes' : 'Activar'}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          </View>
        )}

        {/* Acciones */}
        <View className="flex-row gap-2 px-gutter-mobile pb-2">
          <Pressable
            onPress={() => {
              hapticoToque();
              marcarLeidas();
            }}
            className="min-h-[44px] flex-1 items-center justify-center rounded-xl bg-surface-container py-2.5"
            accessibilityRole="button"
            accessibilityLabel="Marcar todas como leídas"
          >
            <Text className="text-label-md font-semibold text-on-surface">
              Marcar leídas
            </Text>
          </Pressable>
        </View>

        {/* Lista */}
        <View className="gap-2 px-gutter-mobile">
          {lista.isError ? (
            <ErrorConReintento
              mensaje={lista.error instanceof Error ? lista.error.message : 'No se pudieron cargar las alertas.'}
              intentarDeNuevo={() => void lista.refetch()}
            />
          ) : lista.isLoading ? (
            <Vacio
              titulo="Cargando alertas…"
              descripcion="Consultando las alertas del invernadero."
            />
          ) : (lista.data ?? []).length === 0 ? (
            <Vacio
              titulo="Sin notificaciones"
              descripcion="Cuando el invernadero dispare eventos verás los avisos aquí."
            />
          ) : (
            lista.data?.map((n) => {
              const meta = ICONO_TIPO[n.tipo];

              return (
                <Pressable
                  key={n.id}
                  onPress={() => {
                    hapticoToque();
                    if (n.leida) return;
                    marcarLeidas(n.id);
                  }}
                  className={`flex-row items-start gap-2 rounded-xl bg-surface-container-lowest p-3 shadow-sm ${
                    n.leida ? '' : 'border-l-4 border-l-primary'
                  }`}
                  accessibilityRole="button"
                  accessibilityLabel={`${n.titulo}: ${n.cuerpo}`}
                >
                  <View
                    className="h-9 w-9 items-center justify-center rounded-xl"
                    style={{ backgroundColor: meta.fondo }}
                  >
                    <MaterialIcons
                      name={meta.icono}
                      size={18}
                      color={meta.color}
                    />
                  </View>

                  <View className="flex-1">
                    <Text className="text-title-sm text-on-surface">
                      {n.titulo}
                    </Text>

                    <Text className="text-body-sm text-on-surface-variant">
                      {n.cuerpo}
                    </Text>

                    <Text className="mt-0.5 text-label-sm text-on-surface-variant">
                      {relativo(n.fecha)}
                    </Text>
                  </View>

                  {!n.leida && (
                    <View className="mt-1 h-2 w-2 rounded-full bg-primary" />
                  )}
                </Pressable>
              );
            })
          )}
        </View>
      </ScrollView>

    </View>
  );
}