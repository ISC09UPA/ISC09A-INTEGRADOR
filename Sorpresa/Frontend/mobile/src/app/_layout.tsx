import { useEffect } from 'react';
import { Slot } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, DMSans_400Regular, DMSans_500Medium, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import { AuthProvider } from '@/context/AuthContext';
import { ModoProvider } from '@/context/ModoContext';
import { ConexionProvider } from '@/context/ConexionContext';
import LimiteErrores from '@/components/sistema/LimiteErrores';
import { useToqueNotificacion } from '@/api/notificaciones';

SplashScreen.preventAutoHideAsync();

/** Navega al detalle de la renta al tocar una notificación push. */
function OyenteNotificaciones() {
  useToqueNotificacion();
  return null;
}

export default function RootLayout() {
  const [fuentesListas] = useFonts({ DMSans_400Regular, DMSans_500Medium, DMSans_700Bold });

  useEffect(() => {
    if (fuentesListas) SplashScreen.hideAsync();
  }, [fuentesListas]);

  if (!fuentesListas) return null;

  return (
    <LimiteErrores>
      <AuthProvider>
        <ConexionProvider>
          <ModoProvider>
            <OyenteNotificaciones />
            <StatusBar style="dark" />
            <Slot />
          </ModoProvider>
        </ConexionProvider>
      </AuthProvider>
    </LimiteErrores>
  );
}
