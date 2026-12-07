import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Vidrio from '@/components/ui/Vidrio';
import RentaDato from './RentaDato';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel, radius, rentaEstadoColor, rentaEstadoTinte } from '@/constants/tokens';
import { formatearFecha, formatearPeso } from '@/utils/fechas';
import { formatearDinero } from '@/utils/dinero';
import type { Locker, Renta } from '@/types';

interface Props {
  renta: Renta;
  locker?: Locker;
  onPress: () => void;
}

export default function RentaItem({ renta, locker, onPress }: Props) {
  const d = useDiseno();
  const tinte = rentaEstadoTinte[renta.estado];
  const color = rentaEstadoColor[renta.estado];

  return (
    <Vidrio tinte={pastel.cielo} style={[s.item, { padding: d.estrecho ? 12 : 16 }]}>
      <Pressable onPress={onPress} style={[s.contenido, { gap: d.bajo ? 10 : 12 }]}>
        <View style={s.cabecera}>
          <View style={s.identidad}>
            <Text style={[s.titulo, { fontSize: d.estrecho ? 15 : 16 }]}>Renta #{renta.id}</Text>
            <Text style={[s.locker, { fontSize: d.estrecho ? 12 : 13 }]}>
              Locker {locker?.codigo ?? `#${renta.lockerId}`}
            </Text>
          </View>
          <View style={[s.estado, { backgroundColor: tinte }]}>
            <View style={[s.punto, { backgroundColor: color }]} />
            <Text style={[s.estadoTexto, { color, fontSize: d.estrecho ? 10 : 11 }]}>{renta.estado}</Text>
          </View>
        </View>

        <View style={[s.datos, { gap: d.bajo ? 8 : 10 }]}>
          <RentaDato etiqueta="Inicio" valor={formatearFecha(renta.inicio)} />
          <RentaDato etiqueta="Vencimiento" valor={formatearFecha(renta.fin)} />
          <RentaDato etiqueta="Peso declarado" valor={formatearPeso(renta.pesoDeclaradoKg)} />
          {renta.costo !== undefined && renta.costo !== null && (
            <RentaDato etiqueta="Total" valor={formatearDinero(renta.costo)} />
          )}
          {renta.pesoInicialKg !== null && (
            <RentaDato etiqueta="Peso inicial" valor={formatearPeso(renta.pesoInicialKg)} />
          )}
        </View>

        <Feather name="chevron-right" size={d.icono + 2} color={colors.textoSuave} style={s.flecha} />
      </Pressable>
    </Vidrio>
  );
}

const s = StyleSheet.create({
  item: { borderRadius: radius.lg },
  contenido: { flexDirection: 'column', alignItems: 'stretch' },
  flecha: { alignSelf: 'flex-end' },
  cabecera: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  identidad: { flex: 1, gap: 2 },
  titulo: { fontFamily: font.bold, color: colors.texto },
  locker: { fontFamily: font.regular, color: colors.textoSuave },
  estado: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  punto: { width: 7, height: 7, borderRadius: radius.pill },
  estadoTexto: { fontFamily: font.bold },
  datos: { flex: 1, flexWrap: 'wrap', gap: 8, rowGap: 6 },
});
