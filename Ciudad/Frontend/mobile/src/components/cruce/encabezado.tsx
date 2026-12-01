import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { NOMBRE_CRUCE, UBICACION_CRUCE } from '@/constants/api';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { useAhora, useEstadoCruce } from '@/hooks/use-estado-cruce';
import { textoRol, useSesion } from '@/hooks/use-sesion';

/** Banda de marca de cada pantalla: logo, cruce, titulo, en vivo y hora. */
export function Encabezado({ titulo }: { titulo: string }) {
  const c = useCruceTheme();
  const { estado, servidorDisponible } = useEstadoCruce();
  const { usuario, esCiudadano } = useSesion();
  const ahora = useAhora(1000);

  const enVivo = servidorDisponible && estado !== null;
  const esp32 = estado?.esp32Conectado ?? false;
  const hora =
    ahora === 0 ? '' : new Date(ahora).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return (
    <View style={[styles.banda, { backgroundColor: c.marca }]}>
      <View style={styles.filaMarca}>
        <View style={styles.marca} accessible accessibilityLabel="VíaClara, movilidad inteligente">
          <Logo color={c.acento} />
          <View>
            <Text style={[styles.nombreMarca, { color: c.marcaTexto }]}>
              VÍA<Text style={{ color: c.acento }}>CLARA</Text>
            </Text>
            <Text style={[styles.lema, { color: c.marcaTextoSuave }]}>MOVILIDAD INTELIGENTE</Text>
          </View>
        </View>
        <IndicadorEnVivo activo={enVivo} />
      </View>

      <View style={styles.titulos}>
        <Text style={[styles.ubicacion, { color: c.marcaTextoSuave }]}>
          {NOMBRE_CRUCE} · {UBICACION_CRUCE}
        </Text>
        <Text accessibilityRole="header" style={[styles.titulo, { color: c.marcaTexto }]}>
          {titulo}
        </Text>
      </View>

      <View style={[styles.estadoFila, { borderTopColor: 'rgba(255,255,255,0.12)' }]}>
        <View style={styles.estadoItem}>
          <View style={[styles.punto, { backgroundColor: (esCiudadano ? enVivo : esp32) ? c.acento : c.peligro }]} />
          <Text style={[styles.estadoTexto, { color: c.marcaTextoSuave }]}>
            {estado === null
              ? 'Conectando…'
              : esCiudadano
                ? 'Cruce en operación'
                : esp32
                  ? 'ESP32 en línea'
                  : 'ESP32 sin conexión'}
          </Text>
        </View>
        <Text style={[styles.hora, { color: c.marcaTexto }]}>
          {usuario ? <Text style={[styles.rol, { color: c.marcaTextoSuave }]}>{textoRol(usuario.rol)} · </Text> : null}
          {hora}
        </Text>
      </View>
    </View>
  );
}

function Logo({ color }: { color: string }) {
  return (
    <View style={styles.logo} aria-hidden>
      {[12, 18, 24].map((alto) => (
        <View key={alto} style={{ width: 5, height: alto, borderRadius: 3, backgroundColor: color }} />
      ))}
    </View>
  );
}

function IndicadorEnVivo({ activo }: { activo: boolean }) {
  const c = useCruceTheme();
  const pulso = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!activo) {
      pulso.setValue(1);
      return;
    }
    const bucle = Animated.loop(
      Animated.sequence([
        Animated.timing(pulso, { toValue: 0.25, duration: 700, useNativeDriver: true }),
        Animated.timing(pulso, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    bucle.start();
    return () => bucle.stop();
  }, [activo, pulso]);

  return (
    <View
      accessible
      accessibilityLabel={activo ? 'Datos en vivo' : 'Sin conexión con el servidor'}
      style={[styles.enVivo, { backgroundColor: activo ? 'rgba(58,217,154,0.16)' : 'rgba(240,106,98,0.18)' }]}>
      <Animated.View style={[styles.punto, { backgroundColor: activo ? c.acento : c.peligro, opacity: pulso }]} />
      <Text style={[styles.enVivoTexto, { color: activo ? c.acento : '#FFB3AE' }]}>
        {activo ? 'EN VIVO' : 'SIN CONEXIÓN'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banda: {
    borderRadius: Radio.grande,
    padding: 18,
    gap: 16,
  },
  filaMarca: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  marca: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logo: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    height: 24,
  },
  nombreMarca: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 1,
  },
  lema: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.6,
  },
  titulos: {
    gap: 4,
  },
  ubicacion: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  titulo: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  estadoFila: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  estadoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  estadoTexto: {
    fontSize: 13,
    fontWeight: '600',
  },
  hora: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  rol: {
    fontSize: 12,
    fontWeight: '700',
  },
  punto: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  enVivo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radio.pildora,
  },
  enVivoTexto: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
});
