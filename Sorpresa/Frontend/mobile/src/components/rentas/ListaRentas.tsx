import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Vidrio from '@/components/ui/Vidrio';
import RentaItem from './RentaItem';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';
import type { DatosRentas } from '@/hooks/useRentas';
import type { Locker } from '@/types';

interface Props extends DatosRentas {
  lockers: Locker[];
  onVer: (id: number) => void;
  mensajeVacio?: string;
}

export default function ListaRentas({
  rentas, cargando, error, lockers, onVer, mensajeVacio = 'Todavía no tienes rentas.',
}: Props) {
  const d = useDiseno();
  const porId = useMemo(
    () => new Map(lockers.map((locker) => [locker.id, locker])),
    [lockers],
  );

  if (cargando) {
    return (
      <Vidrio tinte={pastel.cielo} style={s.estado}>
        <ActivityIndicator color={colors.verdeOscuro} />
      </Vidrio>
    );
  }

  if (error) {
    return (
      <Vidrio tinte={pastel.rosa} style={s.estado}>
        <Text style={[s.mensaje, { color: colors.alerta }]}>{error}</Text>
      </Vidrio>
    );
  }

  if (rentas.length === 0) {
    return (
      <Vidrio tinte={pastel.durazno} style={s.estado}>
        <Text style={s.mensaje}>{mensajeVacio}</Text>
      </Vidrio>
    );
  }

  return (
    <View style={{ gap: d.bajo ? 10 : 12 }}>
      {rentas.map((renta) => (
        <RentaItem
          key={renta.id}
          renta={renta}
          locker={porId.get(renta.lockerId)}
          onPress={() => onVer(renta.id)}
        />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  estado: { padding: 20, alignItems: 'center', justifyContent: 'center', minHeight: 72 },
  mensaje: { fontFamily: font.regular, color: colors.textoSuave, textAlign: 'center' },
});
