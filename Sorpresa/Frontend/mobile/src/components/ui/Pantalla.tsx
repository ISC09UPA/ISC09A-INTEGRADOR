import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useDiseno } from '@/hooks/useDiseno';
import BarraConexion from '@/components/sistema/BarraConexion';
import { colors, pastel } from '@/constants/tokens';

interface Props {
  children: ReactNode;
  onRefrescar?: () => Promise<void>;
}

export default function Pantalla({ children, onRefrescar }: Props) {
  const d = useDiseno();
  const [refrescando, setRefrescando] = useState(false);

  const refrescar = async () => {
    setRefrescando(true);
    await onRefrescar?.();
    setRefrescando(false);
  };

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.fondo} pointerEvents="none">
        <View style={[s.blob, s.blobUno]} />
        <View style={[s.blob, s.blobDos]} />
        <View style={[s.blob, s.blobTres]} />
      </View>
      <ScrollView
        contentContainerStyle={[
          s.contenido,
          {
            width: d.anchoContenido,
            gap: d.espacio,
            paddingTop: d.bajo ? 8 : 16,
            paddingBottom: d.bajo ? 24 : 36,
            justifyContent: d.height >= 720 ? ('space-between' as const) : ('flex-start' as const),
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefrescar ? (
            <RefreshControl refreshing={refrescando} onRefresh={refrescar} tintColor={colors.verdeOscuro} />
          ) : undefined
        }
      >
        <BarraConexion />
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F7F2' },
  fondo: StyleSheet.absoluteFill,
  contenido: { flexGrow: 1, alignSelf: 'center' },
  blob: { position: 'absolute', borderRadius: 999, opacity: 0.5 },
  blobUno: { width: 280, height: 280, backgroundColor: pastel.menta, top: -110, right: -80 },
  blobDos: { width: 240, height: 240, backgroundColor: pastel.lavanda, top: '38%', left: -130 },
  blobTres: { width: 200, height: 200, backgroundColor: pastel.durazno, bottom: -70, right: -60 },
});
