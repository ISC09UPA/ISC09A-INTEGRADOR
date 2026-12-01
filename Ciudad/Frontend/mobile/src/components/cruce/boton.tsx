import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icono, type NombreIcono } from '@/components/cruce/icono';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';

export type VarianteBoton = 'primario' | 'peligro' | 'secundario';

interface Props {
  titulo: string;
  onPress: () => void;
  variante?: VarianteBoton;
  icono?: NombreIcono;
  cargando?: boolean;
  deshabilitado?: boolean;
  accessibilityHint?: string;
}

export function Boton({
  titulo,
  onPress,
  variante = 'primario',
  icono,
  cargando = false,
  deshabilitado = false,
  accessibilityHint,
}: Props) {
  const c = useCruceTheme();
  const inactivo = deshabilitado || cargando;

  const estilos: Record<VarianteBoton, { fondo: string; texto: string; borde: string }> = {
    primario: { fondo: c.marca, texto: c.marcaTexto, borde: c.marca },
    peligro: { fondo: c.peligroSolido, texto: '#FFFFFF', borde: c.peligroSolido },
    secundario: { fondo: c.superficie, texto: c.texto, borde: c.borde },
  };
  const e = estilos[variante];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactivo, busy: cargando }}
      accessibilityHint={accessibilityHint}
      disabled={inactivo}
      onPress={onPress}
      style={({ pressed }) => [
        styles.boton,
        { backgroundColor: e.fondo, borderColor: e.borde, opacity: inactivo ? 0.5 : pressed ? 0.85 : 1 },
      ]}>
      <View style={styles.contenido}>
        {cargando ? (
          <ActivityIndicator color={e.texto} />
        ) : icono ? (
          <Icono nombre={icono} color={e.texto} tamano={18} />
        ) : null}
        <Text style={[styles.texto, { color: e.texto }]}>{titulo}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  boton: {
    minHeight: 52,
    borderRadius: Radio.medio,
    borderWidth: 1,
    paddingHorizontal: 18,
    justifyContent: 'center',
  },
  contenido: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  texto: {
    fontSize: 16,
    fontWeight: '700',
  },
});
