import { StyleSheet, Text, View } from 'react-native';

import { Icono } from '@/components/cruce/icono';
import { API_URL } from '@/constants/api';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { useEstadoCruce } from '@/hooks/use-estado-cruce';

/**
 * Aparece solo cuando algo falla: el backend no responde, o el backend
 * responde pero no tiene comunicacion con el ESP32 (agente o puente de la
 * Raspberry apagado, o cable desconectado). Dice exactamente que revisar.
 */
export function AvisoConexion() {
  const c = useCruceTheme();
  const { estado, servidorDisponible } = useEstadoCruce();

  let titulo: string | null = null;
  let detalle = '';

  if (!servidorDisponible) {
    titulo = 'No hay conexión con el servidor';
    detalle = `Revisa que el backend esté corriendo (dotnet run) y que la app apunte a ${API_URL}. El celular y la PC deben estar en la misma red WiFi.`;
  } else if (estado && !estado.esp32Conectado) {
    titulo = 'El servidor no ve al ESP32';
    detalle =
      'Revisa que el programa de la Raspberry Pi esté corriendo (agente_iot.py si usas Azure IoT Hub, o puente_serial.py en la misma red) y que el ESP32 esté conectado por USB.';
  }

  if (!titulo) return null;

  return (
    <View
      accessibilityRole="alert"
      style={[styles.aviso, { backgroundColor: c.avisoFondo, borderColor: c.aviso }]}>
      <Icono nombre={servidorDisponible ? 'alerta' : 'sinConexion'} color={c.avisoTexto} tamano={20} />
      <View style={styles.textos}>
        <Text style={[styles.titulo, { color: c.avisoTexto }]}>{titulo}</Text>
        <Text style={[styles.detalle, { color: c.texto }]}>{detalle}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  aviso: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: Radio.medio,
    borderWidth: 1,
  },
  textos: {
    flex: 1,
    gap: 4,
  },
  titulo: {
    fontSize: 15,
    fontWeight: '700',
  },
  detalle: {
    fontSize: 13,
    lineHeight: 19,
  },
});
