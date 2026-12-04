import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Boton from '@/components/ui/Boton';
import Vidrio from '@/components/ui/Vidrio';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';

type Tono = keyof typeof pastel;

interface Props {
  chip: string;
  titulo: string;
  texto: string;
  boton: string;
  icono?: keyof typeof Feather.glyphMap;
  tono?: Tono;
  onPress: () => void;
}

export default function HeroCard({ chip, titulo, texto, boton, icono = 'plus', tono = 'menta', onPress }: Props) {
  const d = useDiseno();

  return (
    <Vidrio tinte={pastel[tono]} estilo="clear" style={[s.card, { padding: d.padding, gap: d.bajo ? 12 : 16, minHeight: d.bajo ? 190 : 240 }]}>
      <View pointerEvents="none" style={[s.resplandor, s.resplandorUno]} />
      <View pointerEvents="none" style={[s.resplandor, s.resplandorDos]} />
      <View style={s.fila}>
        <View style={s.chip}>
          <Text style={s.chipTxt}>{chip}</Text>
        </View>
        <View style={s.escudo}>
          <Feather name="shield" size={d.icono} color={colors.verdeOscuro} />
        </View>
      </View>
      <Text style={[s.titulo, { fontSize: d.titulo, lineHeight: Math.round(d.titulo * 1.16) }]}>{titulo}</Text>
      <Text style={[s.texto, { fontSize: d.texto }]}>{texto}</Text>
      <Boton titulo={boton} icono={icono} variante="claro" onPress={onPress} />
    </Vidrio>
  );
}

const s = StyleSheet.create({
  card: { padding: 22, gap: 14, minHeight: 232, justifyContent: 'space-between' },
  resplandor: { position: 'absolute', borderRadius: 999, opacity: 0.45 },
  resplandorUno: { width: 150, height: 150, backgroundColor: '#FFFFFF', top: -70, right: -40 },
  resplandorDos: { width: 100, height: 100, backgroundColor: pastel.cielo, bottom: -40, left: -30 },
  fila: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chip: {
    backgroundColor: 'rgba(255,255,255,0.68)', paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)',
  },
  chipTxt: { color: colors.verdeOscuro, fontFamily: font.medium, fontSize: 12 },
  escudo: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.6)',
    alignItems: 'center', justifyContent: 'center',
  },
  titulo: { color: colors.texto, fontFamily: font.bold, fontSize: 32, lineHeight: 36, marginTop: 4 },
  texto: { color: colors.textoSuave, fontFamily: font.regular, fontSize: 14, marginBottom: 4 },
});
