import { StyleSheet, Text, View } from 'react-native';
import { colors, font } from '@/constants/tokens';

export default function RentaDato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <View style={s.contenedor}>
      <Text style={s.etiqueta}>{etiqueta}</Text>
      <Text style={s.valor}>{valor}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  contenedor: { minWidth: 130, gap: 2 },
  etiqueta: { fontFamily: font.medium, fontSize: 10, letterSpacing: 0.4, color: colors.textoSuave },
  valor: { fontFamily: font.regular, fontSize: 13, color: colors.texto },
});
