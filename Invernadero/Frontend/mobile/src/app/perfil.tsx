
import { Confirmar } from '@/components/Confirmar';
import { useCambiarRecibirAlertas, useRecibirAlertas } from '@/hooks/useAlertasCorreo';
import { useDispositivo } from '@/hooks/useTelemetria';
import { MaterialIcons } from '@expo/vector-icons';
import { Link, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSesion } from '../../store/useSesionStore';
import { relativo } from '../../utils/formato';
import { hapticoToque } from '../../utils/haptico';
import { ETIQUETA_ROL } from '../../utils/permisos';
import { useTema } from '@/hooks/useTema';

export default function Perfil() {
  const tema = useTema();
  const { usuario, cerrarSesion } = useSesion();
  const dispositivo = useDispositivo();
  const recibirAlertas = useRecibirAlertas();
  const cambiarAlertas = useCambiarRecibirAlertas();
  const insets = useSafeAreaInsets();
  const [cerrar, setCerrar] = useState(false);

  const online = dispositivo.data?.online ?? false;

  function volver() {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/inicio');
  }

  return (
    <View className="flex-1 bg-surface">
      {/* Encabezado: respeta el área segura */}
      <View
        className="flex-row items-center px-gutter-mobile"
        style={{ paddingTop: insets.top, height: 64 + insets.top }}
      >
        <Pressable
          onPress={volver}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          className="h-10 w-10 items-center justify-center rounded-full bg-surface-container-low"
        >
          <MaterialIcons name="arrow-back" size={22} color={tema.onSurface} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Tarjeta usuario grande */}
        <View className="items-center pb-4">
          <View>
            <View className="h-20 w-20 items-center justify-center rounded-full bg-primary">
              <Text className="text-2xl font-bold text-on-primary">
                {(usuario?.nombre ?? 'US').slice(0, 2).toUpperCase()}
              </Text>
            </View>

            <View
              className="absolute -bottom-1 -right-1 h-5 w-5 items-center justify-center rounded-full bg-surface-container-lowest"
              accessibilityLabel="Estatus en línea"
            >
              <View className={`h-3 w-3 rounded-full ${online ? 'bg-primary' : 'bg-error'}`} />
            </View>
          </View>

          <Text className="pt-3 text-headline-lg font-bold text-on-surface">
            {usuario?.nombre ?? 'Usuario'}
          </Text>

          <Text className="text-body-md text-on-surface-variant">
            {usuario?.email ?? ''}
          </Text>

          <View className="mt-1 rounded-full bg-primary-container px-3 py-1">
            <Text className="text-label-md font-semibold text-on-primary-container">
              {ETIQUETA_ROL[usuario?.rol ?? 'visitante']}
            </Text>
          </View>
        </View>

        {/* Ajustes */}
        <View className="px-gutter-mobile pb-2">
          {/* Estado real de la Raspberry (comando "estado" + última lectura) */}
          <Text className="text-label-lg pb-2 text-on-surface-variant">Raspberry Pi</Text>

          <View className="mb-2 flex-row items-center justify-between rounded-xl bg-surface-container-lowest p-3 shadow-sm">
            <View className="flex-1 pr-2">
              <Text className="text-title-sm text-on-surface">
                {online ? 'En línea' : 'Sin conexión'}
                {dispositivo.data?.online && !dispositivo.data.respondeComandos
                  ? ' · no contesta comandos'
                  : ''}
              </Text>

              <Text className="text-body-sm text-on-surface-variant">
                Última sincronización:{' '}
                {dispositivo.data?.ultimaSync ? relativo(dispositivo.data.ultimaSync) : '—'}
                {dispositivo.isError ? ` · ${dispositivo.error.message}` : ''}
              </Text>
            </View>

            <View className={`h-3 w-3 rounded-full ${online ? 'bg-primary' : 'bg-error'}`} />
          </View>

          {/* Alertas por correo (PUT /api/Usuarios/yo/alertas) */}
          <View className="mb-2 flex-row items-center justify-between rounded-xl bg-surface-container-lowest p-3 shadow-sm">
            <View className="flex-1 flex-row items-center gap-2 pr-2">
              <View className="h-9 w-9 items-center justify-center rounded-xl bg-secondary-container">
                <MaterialIcons name="email" size={20} color={tema.onSecondaryContainer} />
              </View>

              <View className="flex-1">
                <Text className="text-title-sm text-on-surface">Recibir alertas por correo</Text>
                <Text className="text-body-sm text-on-surface-variant">
                  {recibirAlertas.isError
                    ? 'No se pudo leer la preferencia'
                    : cambiarAlertas.isError
                      ? 'No se pudo guardar, intenta de nuevo'
                      : `Sin agua, humedad baja, temperatura alta… a ${usuario?.email ?? 'tu correo'}`}
                </Text>
              </View>
            </View>

            <Switch
              value={recibirAlertas.data ?? false}
              onValueChange={(valor) => {
                hapticoToque();
                cambiarAlertas.mutate(valor);
              }}
              disabled={recibirAlertas.data === undefined || cambiarAlertas.isPending}
              trackColor={{ false: tema.surfaceContainerHighest, true: tema.primary }}
              accessibilityLabel="Recibir alertas por correo"
            />
          </View>

          <Link href="/cambiar-contrasena" asChild>
            <Pressable
              className="mb-2 flex-row items-center justify-between rounded-xl bg-surface-container-lowest p-3 shadow-sm active:scale-[0.98]"
              accessibilityRole="button"
              accessibilityLabel="Cambiar contraseña"
            >
              <View className="flex-row items-center gap-2">
                <View className="h-9 w-9 items-center justify-center rounded-xl bg-secondary-container">
                  <MaterialIcons name="lock-reset" size={20} color={tema.onSecondaryContainer} />
                </View>
                <Text className="text-title-sm text-on-surface">Cambiar contraseña</Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={tema.onSurfaceVariant} />
            </Pressable>
          </Link>

          <Link href="/notificaciones" asChild>
            <Pressable
              className="flex-row items-center justify-between rounded-xl bg-surface-container-lowest p-3 shadow-sm active:scale-[0.98]"
              accessibilityRole="button"
              accessibilityLabel="Abrir notificaciones"
            >
              <View className="flex-row items-center gap-2">
                <View className="h-9 w-9 items-center justify-center rounded-xl bg-secondary-container">
                  <MaterialIcons
                    name="notifications"
                    size={20}
                    color={tema.onSecondaryContainer}
                  />
                </View>

                <Text className="text-title-sm text-on-surface">
                  Notificaciones y permisos
                </Text>
              </View>

              <MaterialIcons
                name="chevron-right"
                size={22}
                color={tema.onSurfaceVariant}
              />
            </Pressable>
          </Link>
        </View>

        {/* Info de versión */}
        <View className="px-gutter-mobile pb-2">
          <View className="rounded-xl bg-surface-container-low p-3">
            <View className="flex-row items-center gap-1.5">
              <MaterialIcons name="eco" size={18} color={tema.primary} />
              <Text className="text-title-sm font-semibold text-on-surface">
                RiegoSmart IA
              </Text>
            </View>

            <Text className="pt-1 text-body-sm text-on-surface-variant">
              Versión demo 1.0 · Expo SDK 58
            </Text>

            {__DEV__ && (
              <Text className="text-[11px] text-on-surface-variant">
                Datos simulados en la capa services/, lista para sustituir por la API real.
              </Text>
            )}
          </View>
        </View>

        {/* Cerrar sesión */}
        <View className="px-gutter-mobile pt-2">
          <Pressable
            onPress={() => {
              hapticoToque();
              setCerrar(true);
            }}
            className="min-h-[48px] items-center justify-center rounded-xl bg-error-container py-3 active:scale-[0.98]"
            accessibilityRole="button"
            accessibilityLabel="Cerrar sesión"
          >
            <View className="flex-row items-center gap-2">
              <MaterialIcons
                name="logout"
                size={18}
                color={tema.onErrorContainer}
              />
              <Text className="text-label-md font-semibold text-on-error-container">
                Cerrar sesión
              </Text>
            </View>
          </Pressable>
        </View>
      </ScrollView>

      <Confirmar
        visible={cerrar}
        titulo="Cerrar sesión"
        descripcion="¿Estás seguro? Volverás a la pantalla de login."
        textoConfirmar="Cerrar sesión"
        peligroso
        onCancelar={() => setCerrar(false)}
        onConfirmar={() => {
          setCerrar(false);
          void cerrarSesion();
        }}
      />
    </View>
  );
}
