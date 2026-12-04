import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Vidrio from '@/components/ui/Vidrio';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';

interface Props {
  icono: keyof typeof Feather.glyphMap;
  titulo: string;
  subtitulo: string;
  tinte?: string;
  onPress: () => void;
}

export default function QuickCard({ icono, titulo, subtitulo, tinte = pastel.lavanda, onPress }: Props) {
  const d = useDiseno();

  return (
    <Pressable style={({ pressed }) => [s.prensa, pressed && s.prensado]} onPress={onPress}>
      <Vidrio
        tinte={tinte}
        estilo="clear"
        style={[s.card, { padding: d.estrecho ? 12 : 14, gap: d.estrecho ? 8 : 10, minHeight: d.bajo ? 64 : 72 }]}
      >
        <View style={[s.icono, { width: d.estrecho ? 36 : 40, height: d.estrecho ? 36 : 40 }]}>
          <Feather name={icono} size={d.icono} color={colors.verdeOscuro} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[s.titulo, { fontSize: Math.max(d.texto - 1, 13) }]}>{titulo}</Text>
          <Text style={[s.sub, { fontSize: Math.max(d.texto - 2, 11) }]}>{subtitulo}</Text>
        </View>
        <Feather name="arrow-up-right" size={Math.max(d.icono - 2, 14)} color={colors.textoSuave} />
      </Vidrio>
    </Pressable>
  );
}

const s = StyleSheet.create({
  prensa: { flex: 1, minWidth: 0 },
  prensado: { opacity: 0.78 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, minHeight: 76 },
  icono: {
    width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.7)',
    alignItems: 'center', justifyContent: 'center',
  },
  titulo: { fontFamily: font.bold, fontSize: 14, color: colors.texto },
  sub: { fontFamily: font.regular, fontSize: 12, color: colors.textoSuave, marginTop: 2 },
});
