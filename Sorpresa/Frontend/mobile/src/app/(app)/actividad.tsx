import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import Pantalla from '@/components/ui/Pantalla';
import Vidrio from '@/components/ui/Vidrio';
import { listarActividad } from '@/api/actividadService';
import { mensajeError } from '@/api/errores';
import { conCache } from '@/api/offline';
import { useAuth } from '@/context/AuthContext';
import { useModo } from '@/context/ModoContext';
import { useDiseno } from '@/hooks/useDiseno';
import { siempre, useEnVivo } from '@/hooks/useEnVivo';
import { modoVista } from '@/constants/demo';
import { colors, font, pastel } from '@/constants/tokens';
import { formatearFecha } from '@/utils/fechas';
import type { ActividadItem, NivelActividad } from '@/types';

type Icono = keyof typeof Feather.glyphMap;

const tinte: Record<NivelActividad, string> = { info: pastel.cielo, exito: pastel.menta, alerta: pastel.rosa };

function icono(item: ActividadItem): Icono {
  if (item.tipo === 'comando') return item.nivel === 'exito' ? 'unlock' : item.nivel === 'alerta' ? 'alert-triangle' : 'send';
  if (item.tipo === 'evento') return item.nivel === 'alerta' ? 'alert-octagon' : item.nivel === 'exito' ? 'check-circle' : 'box';
  return item.nivel === 'alerta' ? 'clock' : item.nivel === 'exito' ? 'check' : 'package';
}

/** Historial real: rentas, aperturas y eventos físicos de los lockers (se actualiza en vivo). */
export default function Actividad() {
  const router = useRouter();
  const { usuario } = useAuth();
  const { modo } = useModo();
  const d = useDiseno();
  const todos = modo === 'admin' && usuario?.rol === 'Administrador';
  const [items, setItems] = useState<ActividadItem[]>([]);
  const [cargando, setCargando] = useState(!modoVista);
  const [error, setError] = useState(modoVista ? 'El modo demostración no consulta la actividad.' : '');
  const [desdeCache, setDesdeCache] = useState(false);

  const recargar = useCallback(async () => {
    if (modoVista) return;
    try {
      setCargando(true);
      const r = await conCache(todos ? 'actividad-todos' : 'actividad', () => listarActividad(todos));
      setItems(r.datos);
      setDesdeCache(r.desdeCache);
      setError('');
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }, [todos]);

  useFocusEffect(useCallback(() => { void recargar(); }, [recargar]));
  useEnVivo(recargar, { renta: siempre, comando: siempre, locker: siempre });

  return (
    <Pantalla onRefrescar={recargar}>
      <Vidrio tinte={pastel.lavanda} style={[s.cabecera, { padding: d.estrecho ? 14 : 18 }]}>
        <Text style={[s.titulo, { fontSize: d.titulo }]}>Actividad</Text>
        <Text style={[s.sub, { fontSize: d.texto }]}>
          {todos ? 'Eventos de todos los lockers y usuarios.' : 'Tus rentas, aperturas y avisos del locker.'}
          {desdeCache ? ' (datos guardados)' : ''}
        </Text>
      </Vidrio>

      {cargando && items.length === 0 ? (
        <Vidrio tinte={pastel.cielo} style={s.estado}><ActivityIndicator color={colors.verdeOscuro} /></Vidrio>
      ) : error && items.length === 0 ? (
        <Vidrio tinte={pastel.rosa} style={s.estado}><Text style={[s.vacio, { color: colors.alerta }]}>{error}</Text></Vidrio>
      ) : items.length === 0 ? (
        <Vidrio tinte={pastel.durazno} style={s.estado}>
          <Text style={s.vacio}>Todavía no hay actividad. Crea una renta para empezar.</Text>
        </Vidrio>
      ) : (
        items.map((item) => (
          <Pressable
            key={item.id}
            testID="actividad-item"
            accessibilityRole={item.rentaId ? 'button' : 'text'}
            accessibilityLabel={`${item.titulo}. ${item.detalle}. ${formatearFecha(item.fechaUtc)}`}
            disabled={!item.rentaId}
            onPress={() => item.rentaId && router.push({ pathname: '/rentas/[id]', params: { id: String(item.rentaId) } })}
          >
            <Vidrio
              tinte={tinte[item.nivel]}
              estilo="clear"
              style={[s.evento, { padding: d.estrecho ? 11 : 14, gap: d.estrecho ? 9 : 12 }]}
            >
              <View style={[s.icono, { width: d.estrecho ? 36 : 40, height: d.estrecho ? 36 : 40 }]}>
                <Feather name={icono(item)} size={d.icono} color={item.nivel === 'alerta' ? colors.alerta : colors.verdeOscuro} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.eventoTitulo, { fontSize: Math.max(d.texto, 13) }]}>{item.titulo}</Text>
                <Text style={[s.eventoDetalle, { fontSize: Math.max(d.texto - 2, 11) }]} numberOfLines={2}>
                  {item.lockerCodigo ? `${item.lockerCodigo} · ` : ''}{item.detalle}
                </Text>
              </View>
              <Text style={[s.hora, { fontSize: d.estrecho ? 10 : 11 }]}>{formatearFecha(item.fechaUtc)}</Text>
            </Vidrio>
          </Pressable>
        ))
      )}
    </Pantalla>
  );
}

const s = StyleSheet.create({
  cabecera: { padding: 18, gap: 4 },
  titulo: { fontFamily: font.bold, fontSize: 28, color: colors.texto },
  sub: { fontFamily: font.regular, fontSize: 14, color: colors.textoSuave },
  estado: { padding: 20, alignItems: 'center', justifyContent: 'center', minHeight: 72 },
  vacio: { fontFamily: font.regular, color: colors.textoSuave, textAlign: 'center' },
  evento: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  icono: { width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.7)', alignItems: 'center', justifyContent: 'center' },
  eventoTitulo: { fontFamily: font.bold, fontSize: 14, color: colors.texto },
  eventoDetalle: { fontFamily: font.regular, fontSize: 12, color: colors.textoSuave, marginTop: 2 },
  hora: { fontFamily: font.medium, fontSize: 12, color: colors.textoSuave, maxWidth: 90, textAlign: 'right' },
});
