import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Pantalla from '@/components/ui/Pantalla';
import Vidrio from '@/components/ui/Vidrio';
import { useModo } from '@/context/ModoContext';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';

type Evento = {
  icono: keyof typeof Feather.glyphMap;
  titulo: string;
  detalle: string;
  hora: string;
  tinte: string;
};

const usuarios: Evento[] = [
  { icono: 'lock', titulo: 'Renta confirmada', detalle: 'Locker A-02 · 2 h 30 min', hora: '10:24', tinte: pastel.menta },
  { icono: 'unlock', titulo: 'Puerta abierta', detalle: 'Locker A-02 · Puerta cerrada después', hora: '10:22', tinte: pastel.cielo },
  { icono: 'shield', titulo: 'Acceso verificado', detalle: 'Validación de rostro correcta', hora: '10:20', tinte: pastel.lavanda },
];

const administradores: Evento[] = [
  { icono: 'alert-triangle', titulo: 'Locker en mantenimiento', detalle: 'B-01 · Puerta abierta', hora: '11:05', tinte: pastel.durazno },
  { icono: 'check-circle', titulo: 'Comando ejecutado', detalle: 'A-03 · Cierre confirmado', hora: '10:48', tinte: pastel.menta },
  { icono: 'user-plus', titulo: 'Nuevo usuario', detalle: 'maria@lockersmart.com', hora: '09:31', tinte: pastel.lavanda },
];

export default function Actividad() {
  const { modo } = useModo();
  const d = useDiseno();
  const eventos = modo === 'admin' ? administradores : usuarios;

  return (
    <Pantalla>
      <Vidrio tinte={pastel.lavanda} style={[s.cabecera, { padding: d.estrecho ? 14 : 18 }]}>
        <Text style={[s.titulo, { fontSize: d.titulo }]}>Actividad</Text>
        <Text style={[s.sub, { fontSize: d.texto }]}>
          {modo === 'admin'
            ? 'Alertas y eventos de todos los lockers.'
            : 'Tus avisos y movimientos recientes.'}
        </Text>
      </Vidrio>

      {eventos.map((evento) => (
        <Vidrio
          key={evento.titulo}
          tinte={evento.tinte}
          estilo="clear"
          style={[s.evento, { padding: d.estrecho ? 11 : 14, gap: d.estrecho ? 9 : 12 }]}
        >
          <View style={[s.icono, { width: d.estrecho ? 36 : 40, height: d.estrecho ? 36 : 40 }]}>
            <Feather name={evento.icono} size={d.icono} color={colors.verdeOscuro} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[s.eventoTitulo, { fontSize: Math.max(d.texto, 13) }]}>{evento.titulo}</Text>
            <Text style={[s.eventoDetalle, { fontSize: Math.max(d.texto - 2, 11) }]}>{evento.detalle}</Text>
          </View>
          <Text style={[s.hora, { fontSize: d.estrecho ? 11 : 12 }]}>{evento.hora}</Text>
        </Vidrio>
      ))}
    </Pantalla>
  );
}

const s = StyleSheet.create({
  cabecera: { padding: 18, gap: 4 },
  titulo: { fontFamily: font.bold, fontSize: 28, color: colors.texto },
  sub: { fontFamily: font.regular, fontSize: 14, color: colors.textoSuave },
  evento: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  icono: { width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.7)', alignItems: 'center', justifyContent: 'center' },
  eventoTitulo: { fontFamily: font.bold, fontSize: 14, color: colors.texto },
  eventoDetalle: { fontFamily: font.regular, fontSize: 12, color: colors.textoSuave, marginTop: 2 },
  hora: { fontFamily: font.medium, fontSize: 12, color: colors.textoSuave },
});
