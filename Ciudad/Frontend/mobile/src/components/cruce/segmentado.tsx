import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icono, type NombreIcono } from '@/components/cruce/icono';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';

export interface OpcionSegmento<T extends string | number> {
  valor: T;
  etiqueta: string;
  icono?: NombreIcono;
}

interface Props<T extends string | number> {
  opciones: OpcionSegmento<T>[];
  valor: T | null;
  onCambio: (valor: T) => void;
  deshabilitado?: boolean;
  /** Etiqueta para lectores de pantalla. */
  etiqueta: string;
  /** Color del segmento elegido (por defecto el verde de marca). */
  colorActivo?: string;
}

export function Segmentado<T extends string | number>({
  opciones,
  valor,
  onCambio,
  deshabilitado = false,
  etiqueta,
  colorActivo,
}: Props<T>) {
  const c = useCruceTheme();
  const activo = colorActivo ?? c.marca;

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={etiqueta}
      style={[styles.grupo, { backgroundColor: c.superficieAlterna, opacity: deshabilitado ? 0.55 : 1 }]}>
      {opciones.map((op) => {
        const elegido = op.valor === valor;
        const colorTexto = elegido ? c.marcaTexto : c.textoSuave;
        return (
          <Pressable
            key={String(op.valor)}
            accessibilityRole="radio"
            accessibilityState={{ checked: elegido, disabled: deshabilitado }}
            accessibilityLabel={op.etiqueta}
            disabled={deshabilitado}
            onPress={() => onCambio(op.valor)}
            style={({ pressed }) => [
              styles.opcion,
              elegido && { backgroundColor: activo },
              pressed && !elegido && { opacity: 0.7 },
            ]}>
            {op.icono ? <Icono nombre={op.icono} color={colorTexto} tamano={16} /> : null}
            <Text numberOfLines={1} style={[styles.texto, { color: colorTexto }]}>
              {op.etiqueta}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grupo: {
    flexDirection: 'row',
    borderRadius: Radio.medio,
    padding: 4,
    gap: 4,
  },
  opcion: {
    flex: 1,
    minHeight: 44,
    borderRadius: Radio.chico + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 6,
  },
  texto: {
    fontSize: 14,
    fontWeight: '700',
  },
});
