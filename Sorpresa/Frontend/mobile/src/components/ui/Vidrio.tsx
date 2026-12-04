import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type ViewProps } from 'react-native';
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
  type GlassStyle,
} from 'expo-glass-effect';
import { colors, radius } from '@/constants/tokens';

type Props = ViewProps & {
  children?: ReactNode;
  tinte?: string;
  estilo?: GlassStyle;
  interactivo?: boolean;
};

const vidrioNativo =
  Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

export default function Vidrio({
  children,
  style,
  tinte = colors.superficie,
  estilo = 'regular',
  interactivo = false,
  ...props
}: Props) {
  if (vidrioNativo) {
    return (
      <GlassView
        {...props}
        style={[s.base, style]}
        glassEffectStyle={estilo}
        tintColor={tinte}
        colorScheme="light"
        isInteractive={interactivo}
      >
        {children}
      </GlassView>
    );
  }

  return (
    <View {...props} style={[s.base, s.fallback, style]}>
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: tinte, opacity: 0.24 }]}
      />
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  base: { borderRadius: radius.lg, overflow: 'hidden' },
  fallback: {
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    shadowColor: '#4F6D5D',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
});
