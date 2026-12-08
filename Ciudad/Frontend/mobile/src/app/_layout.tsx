import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { EstadoCruceProvider } from '@/hooks/use-estado-cruce';
import { SesionProvider } from '@/hooks/use-sesion';

SplashScreen.preventAutoHideAsync();

export default function TabLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      {/* la sesion va primero: el estado del cruce decide si pide /publico o /semaforo segun si hay sesion */}
      <SesionProvider>
        <EstadoCruceProvider>
          <AnimatedSplashOverlay />
          <AppTabs />
        </EstadoCruceProvider>
      </SesionProvider>
    </ThemeProvider>
  );
}
