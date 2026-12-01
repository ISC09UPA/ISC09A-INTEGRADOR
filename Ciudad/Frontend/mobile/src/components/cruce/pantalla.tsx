import type { ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AvisoConexion } from '@/components/cruce/aviso-conexion';
import { Encabezado } from '@/components/cruce/encabezado';
import { BottomTabInset, MaxContentWidth } from '@/constants/theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';

/** Estructura comun de las 3 pestanas: encabezado de marca, aviso y contenido con scroll. */
export function Pantalla({ titulo, children }: { titulo: string; children: ReactNode }) {
  const c = useCruceTheme();

  return (
    <SafeAreaView edges={['top']} style={[styles.raiz, { backgroundColor: c.fondo }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.contenido}
        showsVerticalScrollIndicator={false}>
        <Encabezado titulo={titulo} />
        <AvisoConexion />
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  raiz: {
    flex: 1,
  },
  contenido: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 16,
    // en web la barra de pestanas va arriba (app-tabs.web.tsx)
    paddingTop: Platform.OS === 'web' ? 84 : 8,
    paddingBottom: BottomTabInset + 32,
    gap: 16,
  },
});
