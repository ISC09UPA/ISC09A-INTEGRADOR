import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OBJETIVO_LATENCIA_MS, useConexion } from '@/api/conexion';
import { modoVista } from '@/constants/demo';
import { colors, font, pastel, radius } from '@/constants/tokens';

/**
 * Aviso compacto del estado de conexión. Solo aparece cuando hay algo que decir:
 * sin conexión, operaciones pendientes o conexión lenta (> 2 s).
 */
export default function BarraConexion() {
  const { enLinea, latenciaMs, pendientes } = useConexion();
  if (modoVista) return null;

  const lenta = enLinea && latenciaMs !== null && latenciaMs > OBJETIVO_LATENCIA_MS;
  if (enLinea && !lenta && pendientes === 0) return null;

  const texto = !enLinea
    ? `Sin conexión · mostrando datos guardados${pendientes ? ` · ${pendientes} pendiente(s) por enviar` : ''}`
    : lenta
      ? `Conexión lenta (${(latenciaMs / 1000).toFixed(1)} s)`
      : `Enviando ${pendientes} operación(es) guardada(s)…`;

  return (
    <View
      testID="barra-conexion"
      accessibilityRole="alert"
      style={[s.barra, { backgroundColor: !enLinea ? pastel.rosa : pastel.durazno }]}
    >
      <Feather
        name={!enLinea ? 'wifi-off' : lenta ? 'activity' : 'upload-cloud'}
        size={14}
        color={!enLinea ? colors.alerta : colors.verdeOscuro}
      />
      <Text style={[s.texto, { color: !enLinea ? colors.alerta : colors.texto }]}>{texto}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  barra: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md,
  },
  texto: { flex: 1, fontFamily: font.medium, fontSize: 12 },
});
