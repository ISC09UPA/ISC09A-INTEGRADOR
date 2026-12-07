import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Vidrio from '@/components/ui/Vidrio';
import Boton from '@/components/ui/Boton';
import { cancelarRenta, extenderRenta, finalizarRentaAdmin } from '@/api/rentasService';
import { mensajeError } from '@/api/errores';
import { useConexion } from '@/api/conexion';
import { useAuth } from '@/context/AuthContext';
import { colors, font, pastel, radius } from '@/constants/tokens';
import { confirmar } from '@/utils/confirmar';
import { formatearDinero } from '@/utils/dinero';
import { useTarifa } from '@/hooks/useTarifa';
import type { Renta } from '@/types';

const OPCIONES_HORAS = [1, 2, 4];

interface Props {
  renta: Renta;
  onCambio: (renta: Renta) => void;
}

/** Extender, cancelar (usuario) y finalizar (administrador) una renta. */
export default function GestionRenta({ renta, onCambio }: Props) {
  const { usuario } = useAuth();
  const { enLinea } = useConexion();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const tarifa = useTarifa();

  const esDueno = usuario?.id === renta.usuarioId;
  const esAdmin = usuario?.rol === 'Administrador';
  const vigente = renta.estado === 'Activa' || renta.estado === 'Excedida';
  if (!vigente || (!esDueno && !esAdmin)) return null;

  const ejecutar = async (clave: string, accion: () => Promise<Renta>, exito: string) => {
    setError('');
    setAviso('');
    setOcupado(clave);
    try {
      const actualizada = await accion();
      setAviso(exito);
      onCambio(actualizada);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const extender = (horas: number) =>
    ejecutar(`ext-${horas}`, () => extenderRenta(renta.id, horas),
      `Se agregaron ${horas} h (${formatearDinero(tarifa * horas)}) a tu renta.`);

  const cancelar = async () => {
    if (!(await confirmar('Cancelar renta', 'El locker se liberará y la renta no tendrá costo. ¿Continuar?', 'Cancelar renta'))) return;
    await ejecutar('cancelar', () => cancelarRenta(renta.id), 'Renta cancelada.');
  };

  const finalizar = async () => {
    if (!(await confirmar('Finalizar renta', 'Confirma que revisaste el locker y está vacío. Se liberará para otros usuarios.', 'Finalizar'))) return;
    await ejecutar('finalizar', () => finalizarRentaAdmin(renta.id, 'Revisado y liberado por el administrador.'),
      'Renta finalizada por el administrador.');
  };

  return (
    <Vidrio tinte={renta.estado === 'Excedida' ? pastel.rosa : pastel.menta} estilo="clear" style={s.caja}>
      <View style={s.fila}>
        <Feather name="clock" size={16} color={colors.verdeOscuro} />
        <Text style={s.titulo}>
          {renta.estado === 'Excedida' ? 'La renta venció: extiéndela para abrir el locker' : 'Administrar renta'}
        </Text>
      </View>

      {!enLinea && <Text style={s.nota}>Necesitas conexión para modificar la renta.</Text>}

      {esDueno && (
        <View style={s.opciones}>
          {OPCIONES_HORAS.map((h) => (
            <View key={h} style={s.opcion}>
              <Boton
                titulo={`+${h} h · $${(tarifa * h).toFixed(0)}`}
                etiqueta={`Extender ${h} horas por ${formatearDinero(tarifa * h)}`}
                testID={`extender-${h}`}
                variante="claro"
                onPress={() => void extender(h)}
                cargando={ocupado === `ext-${h}`}
                disabled={!!ocupado || !enLinea}
              />
            </View>
          ))}
        </View>
      )}

      {esDueno && renta.estado === 'Activa' && (
        <Boton
          titulo="Cancelar renta"
          testID="cancelar-renta"
          variante="borde"
          icono="x-circle"
          onPress={() => void cancelar()}
          cargando={ocupado === 'cancelar'}
          disabled={!!ocupado || !enLinea}
        />
      )}

      {esAdmin && (
        <Boton
          titulo="Finalizar (administrador)"
          testID="finalizar-renta"
          variante="borde"
          icono="shield"
          onPress={() => void finalizar()}
          cargando={ocupado === 'finalizar'}
          disabled={!!ocupado || !enLinea}
        />
      )}

      {!!aviso && <Text style={[s.nota, { color: colors.verdeOscuro }]}>{aviso}</Text>}
      {!!error && <Text style={[s.nota, { color: colors.alerta }]}>{error}</Text>}
    </Vidrio>
  );
}

const s = StyleSheet.create({
  caja: { padding: 12, gap: 10, borderRadius: radius.md },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titulo: { flex: 1, fontFamily: font.bold, fontSize: 13, color: colors.texto },
  opciones: { flexDirection: 'row', gap: 8 },
  opcion: { flex: 1 },
  nota: { fontFamily: font.regular, fontSize: 12, color: colors.textoSuave },
});
