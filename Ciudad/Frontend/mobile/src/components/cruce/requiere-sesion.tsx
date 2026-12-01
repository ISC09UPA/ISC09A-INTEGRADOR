import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Boton } from '@/components/cruce/boton';
import { Icono } from '@/components/cruce/icono';
import { Pantalla } from '@/components/cruce/pantalla';
import { Tarjeta } from '@/components/cruce/tarjeta';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { useSesion } from '@/hooks/use-sesion';

/**
 * Las pantallas del personal (control, estadisticas, emergencias) solo se
 * muestran con sesion. El usuario normal (sin cuenta) ve este aviso; en el
 * celular ni siquiera aparecen sus pestanas, esto cubre el navegador.
 */
export function RequiereSesion({ titulo, children }: { titulo: string; children: ReactNode }) {
  const c = useCruceTheme();
  const { esCiudadano } = useSesion();

  if (!esCiudadano) return <>{children}</>;

  return (
    <Pantalla titulo={titulo}>
      <Tarjeta etiqueta="Solo personal" titulo="Esta sección es del personal del cruce">
        <View style={styles.fila}>
          <Icono nombre="candado" color={c.textoSuave} tamano={22} />
          <Text style={[styles.texto, { color: c.textoSuave }]}>
            Para ver el estado del cruce y el tráfico no necesitas cuenta. Esta parte es para el administrador y los
            operadores.
          </Text>
        </View>
        <Boton titulo="Entrar como personal" icono="usuario" onPress={() => router.navigate('/cuenta')} />
      </Tarjeta>
    </Pantalla>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  texto: { flex: 1, fontSize: 14, lineHeight: 20 },
});
