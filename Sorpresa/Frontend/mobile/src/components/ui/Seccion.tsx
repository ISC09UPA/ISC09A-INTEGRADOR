import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font } from '@/constants/tokens';

interface Props {
  titulo: string;
  subtitulo?: string;
  children: ReactNode;
}

export default function Seccion({ titulo, subtitulo, children }: Props) {
  const d = useDiseno();

  return (
    <View style={{ gap: d.bajo ? 12 : 14 }}>
      <View style={s.cabecera}>
        <View style={s.linea} />
        <View style={{ flex: 1 }}>
          <Text style={[s.titulo, { fontSize: d.estrecho ? 16 : 17 }]}>{titulo}</Text>
          {subtitulo && <Text style={[s.subtitulo, { fontSize: d.estrecho ? 12 : 13 }]}>{subtitulo}</Text>}
        </View>
      </View>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  linea: { width: 4, height: 28, borderRadius: 2, backgroundColor: colors.verdeClaro },
  titulo: { fontFamily: font.bold, fontSize: 18, color: colors.texto },
  subtitulo: { fontFamily: font.regular, fontSize: 13, color: colors.textoSuave, marginTop: 2 },
});
