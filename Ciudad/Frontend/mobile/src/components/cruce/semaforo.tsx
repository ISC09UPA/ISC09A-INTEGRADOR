import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { useCruceTheme } from '@/hooks/use-cruce-theme';
import type { ColorLuz } from '@/types/cruce';

interface Props {
  /** Luz encendida; null = todo apagado. */
  color: ColorLuz | null;
  /** Diametro de cada luz en px. */
  tamano?: number;
  /** El verde parpadea (fase PARPADEO del ESP32: aviso de cambio). */
  parpadeando?: boolean;
  horizontal?: boolean;
  accessibilityLabel?: string;
}

const ORDEN: ColorLuz[] = ['rojo', 'amarillo', 'verde'];

export function Semaforo({ color, tamano = 18, parpadeando = false, horizontal = false, accessibilityLabel }: Props) {
  const c = useCruceTheme();
  const opacidad = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!parpadeando) {
      opacidad.setValue(1);
      return;
    }
    // mismo ritmo que el firmware: 200 ms encendido / 200 ms apagado
    const bucle = Animated.loop(
      Animated.sequence([
        Animated.timing(opacidad, { toValue: 0.15, duration: 200, useNativeDriver: true }),
        Animated.timing(opacidad, { toValue: 1, duration: 200, useNativeDriver: true }),
      ])
    );
    bucle.start();
    return () => bucle.stop();
  }, [parpadeando, opacidad]);

  const encendido: Record<ColorLuz, string> = {
    rojo: c.luzRoja,
    amarillo: c.luzAmarilla,
    verde: c.luzVerde,
  };

  const hueco = Math.max(3, Math.round(tamano * 0.22));

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel ?? `Semáforo en ${color ?? 'apagado'}`}
      style={[
        styles.caja,
        {
          backgroundColor: c.cajaSemaforo,
          flexDirection: horizontal ? 'row' : 'column',
          padding: hueco,
          gap: hueco,
          borderRadius: tamano * 0.42 + hueco,
        },
      ]}>
      {ORDEN.map((luz) => {
        const activa = luz === color;
        const lampara = (
          <View
            key={luz}
            style={{
              width: tamano,
              height: tamano,
              borderRadius: tamano / 2,
              backgroundColor: activa ? encendido[luz] : c.luzApagada,
              // halo suave en la luz encendida
              shadowColor: encendido[luz],
              shadowOpacity: activa ? 0.8 : 0,
              shadowRadius: activa ? tamano * 0.45 : 0,
              shadowOffset: { width: 0, height: 0 },
              elevation: activa ? 4 : 0,
            }}
          />
        );
        if (activa && luz === 'verde' && parpadeando) {
          return (
            <Animated.View key={luz} style={{ opacity: opacidad }}>
              {lampara}
            </Animated.View>
          );
        }
        return lampara;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: {
    alignSelf: 'flex-start',
    alignItems: 'center',
  },
});
