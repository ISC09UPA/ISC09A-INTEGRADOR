import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, radius } from '@/constants/tokens';

export default function Campo({ label, style, ...props }: { label: string } & TextInputProps) {
  const d = useDiseno();

  return (
    <View style={[s.contenedor, { gap: d.bajo ? 4 : 6 }]}>
      <Text style={[s.label, { fontSize: d.estrecho ? 12 : 13 }]}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.textoSuave}
        style={[
          s.input,
          {
            minHeight: d.campoAltura,
            paddingHorizontal: d.estrecho ? 12 : 14,
            fontSize: d.texto,
          },
          style,
        ]}
        autoCapitalize="none"
        {...props}
      />
    </View>
  );
}

const s = StyleSheet.create({
  contenedor: { width: '100%' },
  label: { fontFamily: font.medium, color: colors.textoSuave },
  input: {
    width: '100%',
    backgroundColor: colors.superficie,
    borderWidth: 1,
    borderColor: colors.borde,
    borderRadius: radius.md,
    paddingVertical: 10,
    fontFamily: font.regular,
    color: colors.texto,
  },
});
