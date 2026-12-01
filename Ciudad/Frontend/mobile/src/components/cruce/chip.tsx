import { StyleSheet, Text, View } from 'react-native';

import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';

export type TonoChip = 'exito' | 'aviso' | 'peligro' | 'neutro';

export function Chip({ texto, tono = 'neutro', punto = false }: { texto: string; tono?: TonoChip; punto?: boolean }) {
  const c = useCruceTheme();
  const tonos: Record<TonoChip, { fondo: string; texto: string; punto: string }> = {
    exito: { fondo: c.acentoFondo, texto: c.acentoTexto, punto: c.acento },
    aviso: { fondo: c.avisoFondo, texto: c.avisoTexto, punto: c.aviso },
    peligro: { fondo: c.peligroFondo, texto: c.peligroTexto, punto: c.peligro },
    neutro: { fondo: c.superficieAlterna, texto: c.textoSuave, punto: c.textoTenue },
  };
  const t = tonos[tono];

  return (
    <View style={[styles.chip, { backgroundColor: t.fondo }]}>
      {punto ? <View style={[styles.punto, { backgroundColor: t.punto }]} /> : null}
      <Text style={[styles.texto, { color: t.texto }]}>{texto}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radio.pildora,
    alignSelf: 'flex-start',
  },
  punto: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  texto: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
