import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Vidrio from '@/components/ui/Vidrio';
import Boton from '@/components/ui/Boton';
import { descartarPendiente, useColaRentas } from '@/api/colaOffline';
import { colors, font, pastel } from '@/constants/tokens';
import { formatearPeso } from '@/utils/fechas';

/** Rentas creadas sin conexión que esperan enviarse (o que el backend rechazó). */
export default function RentasPendientes() {
  const cola = useColaRentas();
  if (!cola.length) return null;

  return (
    <Vidrio tinte={pastel.durazno} style={s.caja} testID="rentas-pendientes">
      <Text style={s.titulo}>Pendientes de enviar</Text>
      {cola.map((item) => (
        <View key={item.id} style={s.fila}>
          <Feather
            name={item.error ? 'alert-circle' : 'clock'}
            size={16}
            color={item.error ? colors.alerta : colors.verdeOscuro}
          />
          <View style={s.info}>
            <Text style={s.texto}>
              {formatearPeso(item.datos.pesoDeclaradoKg)} · {item.datos.duracionHoras} h
            </Text>
            <Text style={[s.detalle, item.error ? { color: colors.alerta } : null]}>
              {item.error ? `No se pudo crear: ${item.error}` : 'Se enviará al recuperar la conexión'}
            </Text>
          </View>
          {!!item.error && (
            <Boton titulo="Quitar" variante="borde" onPress={() => descartarPendiente(item.id)} />
          )}
        </View>
      ))}
    </Vidrio>
  );
}

const s = StyleSheet.create({
  caja: { padding: 14, gap: 10 },
  titulo: { fontFamily: font.bold, fontSize: 14, color: colors.texto },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  info: { flex: 1, gap: 2 },
  texto: { fontFamily: font.medium, fontSize: 13, color: colors.texto },
  detalle: { fontFamily: font.regular, fontSize: 12, color: colors.textoSuave },
});
