import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font } from '@/constants/tokens';

interface Props {
  titulo: string;
  onPress?: () => void;
  variante?: 'oscuro' | 'claro' | 'borde';
  icono?: keyof typeof Feather.glyphMap;
  cargando?: boolean;
  disabled?: boolean;
  /** Texto para lector de pantalla si difiere del título. */
  etiqueta?: string;
  testID?: string;
}

const fondo = { oscuro: colors.verdeOscuro, claro: colors.verdeClaro, borde: 'transparent' };
const texto = { oscuro: '#FFFFFF', claro: colors.verdeOscuro, borde: colors.texto };

export default function Boton({
  titulo, onPress, variante = 'oscuro', icono, cargando, disabled, etiqueta, testID,
}: Props) {
  const d = useDiseno();

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || cargando}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={etiqueta ?? titulo}
      accessibilityState={{ disabled: !!(disabled || cargando), busy: !!cargando }}
      style={({ pressed }) => [
        s.base,
        {
          minHeight: d.botonAltura,
          paddingVertical: d.bajo ? 10 : 12,
          borderRadius: d.estrecho ? 16 : 18,
          gap: d.estrecho ? 6 : 8,
          backgroundColor: fondo[variante],
          opacity: pressed || disabled ? 0.8 : 1,
        },
        variante === 'borde' && s.borde,
      ]}
    >
      {cargando ? (
        <ActivityIndicator color={texto[variante]} />
      ) : (
        <>
          {icono && <Feather name={icono} size={d.icono} color={texto[variante]} />}
          <Text style={[s.txt, { color: texto[variante], fontSize: d.estrecho ? 14 : 15 }]}>{titulo}</Text>
        </>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  base: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  borde: { borderWidth: 1, borderColor: colors.borde },
  txt: { fontFamily: font.medium },
});
