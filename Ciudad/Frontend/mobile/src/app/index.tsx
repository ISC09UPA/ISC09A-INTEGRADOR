import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Chip, type TonoChip } from '@/components/cruce/chip';
import { MapaCruce } from '@/components/cruce/mapa-cruce';
import { Pantalla } from '@/components/cruce/pantalla';
import { Tarjeta } from '@/components/cruce/tarjeta';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { useAhora, useEstadoCruce } from '@/hooks/use-estado-cruce';
import type { NivelTrafico } from '@/types/cruce';
import { colorDeLuz, formatoTiempo, msRestantes, textoFase, textoNivel } from '@/utils/cruce';

const TONO_NIVEL: Record<NivelTrafico, TonoChip> = { bajo: 'exito', medio: 'aviso', alto: 'peligro' };

const TEXTO_LUZ = { verde: 'Verde', amarillo: 'Amarillo', rojo: 'Rojo' } as const;

/**
 * Pestana "Cruce": lo que ve cualquier persona, sin cuenta. Semaforos en vivo,
 * cuenta regresiva y cuantos vehiculos hay en cada acceso.
 */
export default function CruceScreen() {
  const c = useCruceTheme();
  const { estado, recibidoEn } = useEstadoCruce();
  const ahora = useAhora(250);

  const restante = estado && ahora > 0 ? msRestantes(estado, recibidoEn, ahora) : 0;
  const etiquetaCentro = !estado
    ? '…'
    : estado.duracionFaseMs > 0
      ? formatoTiempo(restante, true)
      : textoFase(estado.fase);

  return (
    <Pantalla titulo="Cruce en vivo">
      {estado === null ? (
        <View style={styles.cargando}>
          <ActivityIndicator color={c.acento} />
          <Text style={[styles.suave, { color: c.textoSuave }]}>Conectando con el cruce…</Text>
        </View>
      ) : (
        <>
          <Tarjeta
            etiqueta="Ahora"
            titulo={textoFase(estado.fase)}
            accesorio={
              estado.modo === 'ambulancia' ? <Chip texto="Emergencia en curso" tono="peligro" punto /> : null
            }>
            <MapaCruce
              accesos={estado.accesos}
              accesoEnTurno={estado.accesoEnTurno}
              parpadeando={estado.fase === 'PARPADEO'}
              etiquetaCentro={etiquetaCentro}
            />
            {estado.modo === 'ambulancia' ? (
              <Text style={[styles.suave, { color: c.textoSuave }]}>
                Hay un vehículo de emergencia pasando por el cruce. Los demás accesos esperan en rojo.
              </Text>
            ) : null}
          </Tarjeta>

          <Tarjeta etiqueta="Accesos" titulo={`${estado.totalVehiculos} vehículos en el cruce`}>
            {estado.accesos.map((a) => (
              <View key={a.numero} style={styles.fila}>
                <View
                  accessible
                  accessibilityLabel={`Semáforo ${a.color ? TEXTO_LUZ[a.color] : 'apagado'}`}
                  style={[styles.luz, { backgroundColor: colorDeLuz(c, a.color) }]}
                />
                <View style={styles.textos}>
                  <Text style={[styles.nombre, { color: c.texto }]}>{a.nombre}</Text>
                  <Text style={[styles.suave, { color: c.textoSuave }]}>
                    {a.vehiculos} {a.vehiculos === 1 ? 'vehículo' : 'vehículos'}
                  </Text>
                </View>
                <Chip texto={`Tráfico ${textoNivel(a.nivel).toLowerCase()}`} tono={TONO_NIVEL[a.nivel]} />
              </View>
            ))}
          </Tarjeta>
        </>
      )}
    </Pantalla>
  );
}

const styles = StyleSheet.create({
  cargando: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  luz: { width: 18, height: 18, borderRadius: 9 },
  textos: { flex: 1, gap: 2 },
  nombre: { fontSize: 16, fontWeight: '700' },
  suave: { fontSize: 13, lineHeight: 18 },
});
