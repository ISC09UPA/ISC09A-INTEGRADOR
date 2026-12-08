
import { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTema } from '@/hooks/useTema';

interface Props {
  icono: ComponentProps<typeof MaterialIcons>['name'];
  colorIcono: string;
  fondoIcono: string;
  etiqueta: string;
  valor: string;
  /** Debajo del valor, en varias líneas si no cabe (p. ej. "Óptimo para Lavanda: 20% - 40%"). */
  detalle?: string;
  /** Debajo del valor, p. ej. "última hace 2 días" cuando la lectura ya no es actual. */
  nota?: string;
  /** Fila de control debajo (FilaAccion). */
  children?: ReactNode;
}

/** Tarjeta de telemetría: ícono + etiqueta + valor grande + fila de actuador. */
export function TarjetaMetrica({
  icono,
  colorIcono,
  fondoIcono,
  etiqueta,
  valor,
  detalle,
  nota,
  children,
}: Props) {
  const tema = useTema();

  return (
    <View
      style={[
        s.tarjeta,
        { backgroundColor: tema.surfaceContainerLowest },
      ]}
    >
      <View style={s.encabezado}>
        <View style={s.fila}>
          <View style={[s.icono, { backgroundColor: fondoIcono }]}>
            <MaterialIcons
              name={icono}
              size={22}
              color={colorIcono}
            />
          </View>

          {/* flex: 1 + minWidth 0: los textos largos se ajustan en vez de salirse de la tarjeta */}
          <View style={s.textos}>
            <Text style={[s.sub, { color: tema.onSurfaceVariant }]}>
              {etiqueta}
            </Text>

            <Text style={[s.valor, { color: tema.onSurface }]}>
              {valor}
            </Text>

            {nota && (
              <Text style={[s.sub, { color: tema.onSurfaceVariant }]}>
                {nota}
              </Text>
            )}

            {detalle && (
              <Text style={[s.detalle, { color: tema.primary }]}>
                {detalle}
              </Text>
            )}
          </View>
        </View>
      </View>

      {children}
    </View>
  );
}

const s = StyleSheet.create({
  tarjeta: {
    borderRadius: 16,
    padding: 16,
    gap: 8,
  },
  encabezado: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  fila: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  textos: { flex: 1, minWidth: 0 },
  icono: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sub: { fontSize: 12 },
  valor: { fontSize: 22, fontWeight: '700' },
  detalle: { fontSize: 12, fontWeight: '600', marginTop: 2 },
});
