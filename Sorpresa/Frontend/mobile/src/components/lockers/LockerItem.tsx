import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Vidrio from '@/components/ui/Vidrio';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, estadoColor, font, pastel } from '@/constants/tokens';
import type { Locker, LockerEstado } from '@/types';

const tintes: Record<LockerEstado, string> = {
  Disponible: pastel.menta,
  Ocupado: pastel.durazno,
  Mantenimiento: pastel.lavanda,
};

/** Tolerancia del latido (el backend usa 180 s). */
const LATIDO_VIGENTE_MS = 180_000;

/** null/viejo = la Raspberry no está reportando; undefined = backend sin esta función. */
export function lockerSinSenal(locker: Locker): boolean {
  if (locker.ultimoLatidoUtc === undefined) return false;
  if (!locker.ultimoLatidoUtc) return true;
  return Date.now() - Date.parse(locker.ultimoLatidoUtc) > LATIDO_VIGENTE_MS;
}

interface Props {
  locker: Locker;
  compacta?: boolean;
}

export default function LockerItem({ locker, compacta = false }: Props) {
  const d = useDiseno();
  const tamanoIcono = compacta ? (d.estrecho ? 32 : 36) : (d.estrecho ? 38 : 42);

  return (
    <Vidrio
      tinte={tintes[locker.estado]}
      estilo="clear"
      style={[
        s.card,
        compacta && s.cardCompacta,
        {
          padding: compacta ? (d.estrecho ? 10 : 12) : (d.estrecho ? 11 : 14),
          gap: compacta ? 6 : (d.estrecho ? 9 : 12),
          minHeight: compacta ? (d.bajo ? 94 : 104) : (d.bajo ? 62 : 68),
          flexWrap: compacta ? ('wrap' as const) : ('nowrap' as const),
        },
      ]}
    >
      <View
        style={[
          s.icono,
          { width: tamanoIcono, height: tamanoIcono, borderRadius: Math.round(tamanoIcono * 0.36), backgroundColor: 'rgba(255,255,255,0.7)' },
        ]}
      >
        <Feather name="archive" size={compacta ? d.icono - 2 : d.icono} color={colors.verdeOscuro} />
      </View>
      <View style={s.texto}>
        <Text style={[s.titulo, { fontSize: compacta ? (d.estrecho ? 12 : 13) : Math.max(d.texto, 14) }]}>
          Locker {locker.codigo}
        </Text>
        <Text
          numberOfLines={compacta ? 2 : undefined}
          style={[s.detalle, { fontSize: compacta ? (d.estrecho ? 10 : 11) : Math.max(d.texto - 2, 11) }]}
        >
          {locker.pesoMaximoKg} kg · Puerta {locker.puertaCerrada ? 'cerrada' : 'abierta'}
        </Text>
        {lockerSinSenal(locker) && (
          <Text
            accessibilityLabel="El locker no está reportando conexión"
            style={[s.detalle, { color: colors.alerta, fontSize: compacta ? 10 : 11 }]}
          >
            Sin señal del locker
          </Text>
        )}
      </View>
      <View style={[s.estado, compacta && s.estadoCompacta]}>
        <View style={[s.punto, { backgroundColor: estadoColor[locker.estado] }]} />
        <Text style={[s.estadoTxt, { fontSize: compacta ? 10 : (d.estrecho ? 10 : 11) }]}>{locker.estado}</Text>
      </View>
    </Vidrio>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 70 },
  cardCompacta: { alignItems: 'flex-start' },
  icono: { alignItems: 'center', justifyContent: 'center' },
  texto: { flex: 1, minWidth: 0 },
  titulo: { fontFamily: font.bold, color: colors.texto },
  detalle: { fontFamily: font.regular, color: colors.textoSuave, marginTop: 2 },
  estado: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(255,255,255,0.55)', paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 999,
  },
  estadoCompacta: { width: '100%', alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4 },
  punto: { width: 7, height: 7, borderRadius: 4 },
  estadoTxt: { fontFamily: font.medium, color: colors.texto },
});
