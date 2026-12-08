import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Vidrio from '@/components/ui/Vidrio';
import LockerItem from './LockerItem';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';
import type { DatosLockers } from '@/hooks/useLockers';
import type { Locker } from '@/types';

interface Props extends DatosLockers {
  cuadricula?: boolean;
}

export default function ListaLockers({ lockers, cargando, error, cuadricula = false }: Props) {
  const d = useDiseno();

  const filas = useMemo(() => {
    const resultado: Locker[][] = [];
    for (let i = 0; i < lockers.length; i += 2) resultado.push(lockers.slice(i, i + 2));
    return resultado;
  }, [lockers]);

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
  if (lockers.length === 0) {
    return (
      <Vidrio tinte={pastel.durazno} style={s.estado}>
        <Text style={s.mensaje}>No hay lockers registrados.</Text>
      </Vidrio>
    );
  }

  if (cuadricula) {
    return (
      <View style={[s.grilla, { gap: d.bajo ? 10 : 12 }]}>
        {filas.map((fila, indice) => (
          <View key={`fila-${indice}`} style={[s.fila, { gap: d.bajo ? 10 : 12 }]}>
            {fila.map((locker) => (
              <View key={locker.id} style={s.celda}>
                <LockerItem locker={locker} compacta />
              </View>
            ))}
            {fila.length === 1 && <View style={s.celda} />}
          </View>
        ))}
      </View>
    );
  }

  return (
    <View style={{ gap: d.bajo ? 12 : 14 }}>
      {lockers.map((l) => (
        <LockerItem key={l.id} locker={l} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  grilla: { width: '100%' },
  fila: { flexDirection: 'row', alignItems: 'stretch' },
  celda: { flex: 1, minWidth: 0 },
  estado: { padding: 20, alignItems: 'center', justifyContent: 'center', minHeight: 72 },
  mensaje: { fontFamily: font.regular, color: colors.textoSuave, textAlign: 'center' },
});
