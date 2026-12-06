import { Tabs } from 'expo-router/tabs';
import { Text } from 'react-native';

import { colors } from '@/config';

function icon(emoji: string) {
  return function TabIcon({ focused }: { focused: boolean }) {
    return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{emoji}</Text>;
  };
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primaryDark,
        headerStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { fontWeight: '800', color: colors.text },
        headerShadowVisible: false,
      }}>
      <Tabs.Screen name="index" options={{ title: 'Inicio', tabBarIcon: icon('🏠') }} />
      <Tabs.Screen name="historial" options={{ title: 'Historial', tabBarIcon: icon('📋') }} />
      <Tabs.Screen name="alimentador" options={{ title: 'Alimentador', tabBarIcon: icon('🍽️') }} />
      <Tabs.Screen name="reconocimiento" options={{ title: 'Reconocer', tabBarIcon: icon('📷') }} />
      <Tabs.Screen name="mascota" options={{ title: 'Mascota', tabBarIcon: icon('🐾') }} />
    </Tabs>
  );
}
