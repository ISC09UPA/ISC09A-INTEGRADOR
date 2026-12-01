import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';

interface Props {
  /** Etiqueta pequena en mayusculas sobre el titulo. */
  etiqueta?: string;
  titulo?: string;
  /** Algo a la derecha del titulo (un chip, un boton). */
  accesorio?: ReactNode;
  children?: ReactNode;
  style?: ViewStyle;
  sinRelleno?: boolean;
}

export function Tarjeta({ etiqueta, titulo, accesorio, children, style, sinRelleno }: Props) {
  const c = useCruceTheme();
  const tieneEncabezado = Boolean(etiqueta || titulo || accesorio);

  return (
    <View style={[styles.tarjeta, { backgroundColor: c.superficie, borderColor: c.borde }, style]}>
      {tieneEncabezado && (
        <View style={styles.encabezado}>
          <View style={styles.textos}>
            {etiqueta ? <Text style={[styles.etiqueta, { color: c.textoTenue }]}>{etiqueta}</Text> : null}
            {titulo ? <Text style={[styles.titulo, { color: c.texto }]}>{titulo}</Text> : null}
          </View>
          {accesorio}
        </View>
      )}
      <View style={sinRelleno ? undefined : styles.cuerpo}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: {
    borderRadius: Radio.grande,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  encabezado: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 18,
  },
  textos: {
    flex: 1,
    gap: 4,
  },
  etiqueta: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  titulo: {
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  cuerpo: {
    padding: 18,
    gap: 14,
  },
});
