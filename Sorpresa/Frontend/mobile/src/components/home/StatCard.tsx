import { StyleSheet, Text, View } from 'react-native';
import Vidrio from '@/components/ui/Vidrio';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';

interface Props {
  valor: number;
  etiqueta: string;
  color: string;
  tinte?: string;
  nota?: string;
}

export default function StatCard({ valor, etiqueta, color, tinte = pastel.menta, nota }: Props) {
  const d = useDiseno();

  return (
    <Vidrio
      tinte={tinte}
      estilo="clear"
      style={[s.card, { padding: d.estrecho ? 11 : 14, gap: d.bajo ? 2 : 3 }]}
    >
      <View style={[s.punto, { backgroundColor: color }]} />
      <Text style={[s.valor, { fontSize: d.estrecho ? 22 : 24 }]}>{valor}</Text>
      <Text style={[s.etiqueta, { fontSize: d.estrecho ? 11 : 12 }]}>{etiqueta}</Text>
      {nota && <Text style={s.nota}>{nota}</Text>}
    </Vidrio>
  );
}

const s = StyleSheet.create({
  card: { flex: 1, minWidth: 0, padding: 14, gap: 3 },
  punto: { width: 8, height: 8, borderRadius: 4, marginBottom: 6 },
  valor: { fontFamily: font.bold, fontSize: 26, color: colors.texto },
  etiqueta: { fontFamily: font.medium, fontSize: 12, color: colors.textoSuave },
  nota: { fontFamily: font.regular, fontSize: 11, color: colors.textoSuave, marginTop: 4 },
});
