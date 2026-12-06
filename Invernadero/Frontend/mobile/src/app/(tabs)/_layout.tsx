import { MaterialIcons } from '@expo/vector-icons';
import { Tabs, router, usePathname } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { StatusPill } from '@/components/ui/StatusPill';
import { BotonMicrofono } from '@/components/voz/BotonMicrofono';
import { useDispositivo } from '@/hooks/useTelemetria';
import { useTema } from '@/hooks/useTema';
import { VozProvider } from '@/voz/VozProvider';
import { useSinRed } from '../../../services/offline/conexion';

type NombreIcono = ComponentProps<typeof MaterialIcons>['name'];

function Icono({ nombre, color }: { nombre: NombreIcono; color: string }) {
  return <MaterialIcons name={nombre} size={24} color={color} />;
}

const TITULOS: Record<string, string> = {
  inicio: 'Inicio',
  timeline: 'Timeline',
  voz: 'Voz',
  camara: 'Cámara',
  ajustes: 'Ajustes',
};

function HeaderPersonalizado() {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const dispositivo = useDispositivo();
  const tema = useTema();

  const sinRed = useSinRed();
  const online = !sinRed && (dispositivo.data?.online ?? false);
  const pantalla = pathname.split('/').filter(Boolean).pop() ?? 'inicio';
  const tituloPantalla = TITULOS[pantalla] ?? 'RiegoSmart IA';

  return (
    <View
      className="flex-row items-center justify-between gap-2"
      style={{
        paddingTop: insets.top,
        // En horizontal el notch queda a un lado
        paddingLeft: insets.left + 12,
        paddingRight: insets.right + 12,
        height: 64 + insets.top,
        backgroundColor: tema.surface,
      }}
    >
      <View className="min-w-0 flex-1 flex-row items-center gap-space-xs">
        <Pressable
          onPress={() => router.push('/opciones')}
          accessibilityRole="button"
          accessibilityLabel="Abrir opciones"
          className="h-10 w-10 items-center justify-center rounded-xl"
          style={{ backgroundColor: tema.primaryContainer }}
        >
          <MaterialIcons name="settings" size={22} color={tema.primary} />
        </Pressable>

        <View className="min-w-0 flex-1 flex-col">
          <Text
            numberOfLines={1}
            className="text-title-sm"
            style={{ fontWeight: '600', color: tema.onSurface }}
          >
            RiegoSmart IA
          </Text>

          <Text
            numberOfLines={1}
            className="text-label-sm"
            style={{ fontWeight: '500', color: tema.onSurfaceVariant }}
          >
            {tituloPantalla}
          </Text>
        </View>
      </View>

      <View className="shrink-0 flex-row items-center gap-space-sm">
        <StatusPill online={online} />
      </View>
    </View>
  );
}

export default function LayoutPestanas() {
  const tema = useTema();
  const insets = useSafeAreaInsets();

  return (
    <VozProvider>
      <Tabs
        screenOptions={{
          header: () => <HeaderPersonalizado />,
          headerShown: true,

          tabBarActiveTintColor: tema.primary,
          tabBarInactiveTintColor: tema.onSurfaceVariant,
          tabBarLabelStyle: {
            fontSize: 11,
            fontWeight: '500',
          },
          tabBarStyle: {
            height: 64 + insets.bottom,
            paddingBottom: Math.max(insets.bottom, 8),
            paddingTop: 6,
            backgroundColor: tema.surface,
          },
          sceneStyle: {
            backgroundColor: tema.surface,
          },
        }}
      >
        <Tabs.Screen
          name="inicio"
          options={{
            title: 'Inicio',
            tabBarIcon: ({ color }) => <Icono nombre="home" color={String(color)} />,
          }}
        />

        <Tabs.Screen
          name="timeline"
          options={{
            title: 'Timeline',
            tabBarIcon: ({ color }) => <Icono nombre="timeline" color={String(color)} />,
          }}
        />

        {/* Voz: el botón de micrófono global ocupa el centro de la barra. */}
        <Tabs.Screen
          name="voz"
          options={{
            title: 'Voz',
            tabBarButton: () => <BotonMicrofono />,
          }}
        />

        <Tabs.Screen
          name="camara"
          options={{
            title: 'Cámara',
            tabBarIcon: ({ color }) => <Icono nombre="photo-camera" color={String(color)} />,
          }}
        />

        <Tabs.Screen
          name="ajustes"
          options={{
            title: 'Ajustes',
            tabBarIcon: ({ color }) => <Icono nombre="tune" color={String(color)} />,
          }}
        />

        <Tabs.Screen
          name="notificaciones"
          options={{ href: null, headerShown: false }}
        />
      </Tabs>
    </VozProvider>
  );
}

