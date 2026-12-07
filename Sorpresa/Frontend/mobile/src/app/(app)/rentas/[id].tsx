import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import Pantalla from '@/components/ui/Pantalla';
import Vidrio from '@/components/ui/Vidrio';
import Boton from '@/components/ui/Boton';
import RentaDato from '@/components/rentas/RentaDato';
import AperturaLocker from '@/components/rentas/AperturaLocker';
import GestionRenta from '@/components/rentas/GestionRenta';
import { obtenerRenta } from '@/api/rentasService';
import { mensajeError } from '@/api/errores';
import { conCache } from '@/api/offline';
import { useEnVivo } from '@/hooks/useEnVivo';
import { modoVista } from '@/constants/demo';
import { MENSAJE_RENTAS_DEMO } from '@/hooks/useRentas';
import { useLockers } from '@/hooks/useLockers';
import { useDiseno } from '@/hooks/useDiseno';
import {
  colors, font, pastel, radius, rentaEstadoColor, rentaEstadoTinte,
} from '@/constants/tokens';
import { formatearFecha, formatearPeso } from '@/utils/fechas';
import { formatearDinero } from '@/utils/dinero';
import type { Renta } from '@/types';

export default function DetalleRenta() {
  const router = useRouter();
  const d = useDiseno();
  const { id } = useLocalSearchParams<{ id: string }>();
  const rentaId = Number(id);
  const idValido = Number.isInteger(rentaId) && rentaId > 0;
  const lockers = useLockers();

  const [renta, setRenta] = useState<Renta | null>(null);
  const [desdeCache, setDesdeCache] = useState(false);
  const [cargando, setCargando] = useState(idValido && !modoVista);
  const [error, setError] = useState(
    !idValido ? 'Identificador de renta no válido.' : modoVista ? MENSAJE_RENTAS_DEMO : '',
  );

  const recargar = useCallback(async () => {
    if (!idValido || modoVista) return;

    try {
      setCargando(true);
      const r = await conCache(`renta:${rentaId}`, () => obtenerRenta(rentaId));
      setRenta(r.datos);
      setDesdeCache(r.desdeCache);
      setError('');
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }, [idValido, rentaId]);

  useFocusEffect(useCallback(() => {
    void recargar();
  }, [recargar]));

  // La renta se actualiza sola cuando el locker confirma la devolución o vence.
  const esEstaRenta = useCallback((d: { rentaId: number | null }) => d.rentaId === rentaId, [rentaId]);
  useEnVivo(recargar, { renta: esEstaRenta });

  const locker = lockers.lockers.find((l) => l.id === renta?.lockerId);
  const estado = renta?.estado;

  return (
    <Pantalla onRefrescar={recargar}>
      <Vidrio tinte={pastel.cielo} style={[s.cabecera, { padding: d.estrecho ? 14 : 18 }]}>
        <Text style={[s.titulo, { fontSize: d.titulo }]}>Detalle de renta</Text>
        <Text style={[s.sub, { fontSize: d.texto }]}>
          {desdeCache ? 'Datos guardados (sin conexión).' : 'Información real del backend.'}
        </Text>
      </Vidrio>

      {cargando ? (
        <Vidrio tinte={pastel.cielo} style={s.estado}>
          <ActivityIndicator color={colors.verdeOscuro} />
        </Vidrio>
      ) : error ? (
        <Vidrio tinte={pastel.rosa} style={s.estado}>
          <Text style={[s.mensaje, { color: colors.alerta }]}>{error}</Text>
        </Vidrio>
      ) : renta ? (
        <Vidrio tinte={colors.superficie} style={[s.tarjeta, { padding: d.estrecho ? 14 : 18 }]}>
          <View>
            <Text style={[s.id, { fontSize: d.estrecho ? 20 : 24 }]}>Renta #{renta.id}</Text>
            <Text style={[s.locker, { fontSize: d.texto }]}>
              Locker {locker?.codigo ?? `#${renta.lockerId}`}
            </Text>
          </View>

          {estado && (
            <Vidrio tinte={rentaEstadoTinte[estado]} style={[s.estadoChip, { backgroundColor: rentaEstadoTinte[estado] }]}>
              <View style={[s.punto, { backgroundColor: rentaEstadoColor[estado] }]} />
              <Text style={[s.estadoTexto, { color: rentaEstadoColor[estado] }]}>{estado}</Text>
            </Vidrio>
          )}

          <View style={[s.datos, { gap: d.bajo ? 12 : 16 }]}>
            <RentaDato etiqueta="Fecha de inicio" valor={formatearFecha(renta.inicio)} />
            <RentaDato etiqueta="Fecha de vencimiento" valor={formatearFecha(renta.fin)} />
            <RentaDato etiqueta="Peso declarado" valor={formatearPeso(renta.pesoDeclaradoKg)} />
            {renta.costo !== undefined && renta.costo !== null && (
              <RentaDato etiqueta="Total" valor={formatearDinero(renta.costo)} />
            )}
            {renta.pesoInicialKg !== null && (
              <RentaDato etiqueta="Peso inicial" valor={formatearPeso(renta.pesoInicialKg)} />
            )}
            {renta.pesoFinalKg !== null && (
              <RentaDato etiqueta="Peso final" valor={formatearPeso(renta.pesoFinalKg)} />
            )}
            {renta.fechaFinalizacion && (
              <RentaDato etiqueta="Finalización" valor={formatearFecha(renta.fechaFinalizacion)} />
            )}
          </View>

          {!!renta.notaAdministrador && (
            <Text style={[s.sub, { fontSize: d.texto }]}>Nota del administrador: {renta.notaAdministrador}</Text>
          )}

          <GestionRenta
            renta={renta}
            onCambio={(r) => { setRenta(r); setDesdeCache(false); void lockers.recargar(); }}
          />

          <AperturaLocker renta={renta} lockerCodigo={locker?.codigo} />

          <Vidrio tinte={pastel.lavanda} style={[s.nota, { padding: d.estrecho ? 10 : 12 }]}>
            <Feather name="info" size={d.icono} color={colors.verdeOscuro} />
            <Text style={[s.notaTexto, { fontSize: d.estrecho ? 11 : 12 }]}>
              La confirmación física depende del evento enviado por el dispositivo. La app no
              finaliza la renta automáticamente.
            </Text>
          </Vidrio>
        </Vidrio>
      ) : null}

      <Boton
        titulo="Volver a mis rentas"
        variante="borde"
        icono="arrow-left"
        onPress={() => router.push('/rentas')}
      />
      <Boton
        titulo="Ver lockers"
        variante="claro"
        icono="archive"
        onPress={() => router.push('/lockers')}
      />
    </Pantalla>
  );
}

const s = StyleSheet.create({
  cabecera: { gap: 4 },
  titulo: { fontFamily: font.bold, color: colors.texto },
  sub: { fontFamily: font.regular, color: colors.textoSuave },
  estado: { padding: 20, alignItems: 'center', justifyContent: 'center', minHeight: 72 },
  mensaje: { fontFamily: font.regular, textAlign: 'center' },
  tarjeta: { gap: 14, borderRadius: radius.lg },
  id: { fontFamily: font.bold, color: colors.texto },
  locker: { fontFamily: font.regular, color: colors.textoSuave },
  estadoChip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  punto: { width: 7, height: 7, borderRadius: radius.pill },
  estadoTexto: { fontFamily: font.bold, fontSize: 11 },
  datos: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 12 },
  nota: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  notaTexto: { flex: 1, fontFamily: font.regular, color: colors.textoSuave },
});
