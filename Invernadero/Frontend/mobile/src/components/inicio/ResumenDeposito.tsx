
import { MaterialIcons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { useTema } from '@/hooks/useTema';
import { anchoBarra, textoConUnidad } from '../../../utils/valoresSensor';

interface Props {
  /** % del depósito; undefined si el sensor no ha mandado dato (o el dato ya no es actual). */
  nivelDeposito?: number;
  /** "última hace X" si la lectura del nivel ya no es actual. */
  notaNivel?: string;
  /** mL del último riego; undefined si no hay riegos o no se midió. */
  ultimoRiegoMl?: number;
  /** Cuándo fue el último riego, ya formateado; undefined si no hay riegos. */
  ultimoRiegoCuando?: string;
}

/** Fila de dos tarjetas: nivel del depósito y último riego. */
export function ResumenDeposito({
  nivelDeposito,
  notaNivel,
  ultimoRiegoMl,
  ultimoRiegoCuando,
}: Props) {
  const tema = useTema();

  return (
    <View style={s.fila}>
      <View
        style={[
          s.tarjeta,
          { backgroundColor: tema.surfaceContainerLowest },
        ]}
      >
        <MaterialIcons
          name="inventory-2"
          size={20}
          color={tema.onSecondaryContainer}
        />

        <Text style={[s.sub, { color: tema.onSurfaceVariant }]}>
          Depósito Principal
        </Text>

        <Text style={[s.valor, { color: tema.onSurface }]}>
          {textoConUnidad(nivelDeposito, '%', 0)}
        </Text>

        {notaNivel && (
          <Text style={[s.sub, { color: tema.onSurfaceVariant }]}>{notaNivel}</Text>
        )}

        <View
          style={[
            s.barraFondo,
            { backgroundColor: tema.surfaceContainerHighest },
          ]}
        >
          <View
            style={[
              s.barra,
              {
                width: anchoBarra(nivelDeposito),
                backgroundColor: tema.secondary,
              },
            ]}
          />
        </View>
      </View>

      <View
        style={[
          s.tarjeta,
          { backgroundColor: tema.surfaceContainerLowest },
        ]}
      >
        <MaterialIcons
          name="schedule"
          size={20}
          color={tema.onPrimaryContainer}
        />

        <Text style={[s.sub, { color: tema.onSurfaceVariant }]}>
          Último Riego
        </Text>

        <Text style={[s.valor, { color: tema.onSurface }]}>
          {textoConUnidad(ultimoRiegoMl, ' mL', 0)}
        </Text>

        <Text style={[s.sub, { color: tema.onSurfaceVariant }]}>
          {ultimoRiegoCuando ?? 'Sin riegos registrados'}
        </Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  fila: { flexDirection: 'row', gap: 8 },
  tarjeta: {
    flex: 1,
    minWidth: 0,
    borderRadius: 16,
    padding: 16,
    gap: 8,
  },
  sub: { fontSize: 12 },
  valor: { fontSize: 20, fontWeight: '700' },
  barraFondo: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barra: {
    height: '100%',
    borderRadius: 4,
  },
});
