import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Pantalla from '@/components/ui/Pantalla';
import Boton from '@/components/ui/Boton';
import Vidrio from '@/components/ui/Vidrio';
import { useAuth } from '@/context/AuthContext';
import { quitarPush } from '@/api/notificaciones';
import { confirmar } from '@/utils/confirmar';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';

export default function Perfil() {
  const { usuario, cerrarSesion } = useAuth();
  const d = useDiseno();
  if (!usuario) return null;

  const nombre = usuario.nombre.split(' ')[0] ?? usuario.nombre;

  return (
    <Pantalla>
      <Vidrio tinte={pastel.menta} style={[s.perfil, { padding: d.estrecho ? 16 : 22, gap: d.bajo ? 4 : 6 }]}>
        <View style={[s.avatar, { width: d.estrecho ? 64 : 78, height: d.estrecho ? 64 : 78, borderRadius: d.estrecho ? 32 : 39 }]}>
          <Feather name="user" size={d.icono + 14} color={colors.verdeOscuro} />
        </View>
        <Text style={[s.nombre, { fontSize: d.estrecho ? 19 : 22 }]}>{usuario.nombre}</Text>
        <Text style={[s.email, { fontSize: Math.max(d.texto - 1, 12) }]}>{usuario.email}</Text>
        <View style={s.rol}>
          <Text style={s.rolTxt}>{usuario.rol}</Text>
        </View>
      </Vidrio>

      <Vidrio tinte={pastel.cielo} style={[s.datos, { padding: d.estrecho ? 12 : 16, gap: d.bajo ? 10 : 14 }]}>
        <Fila icono="user" etiqueta="Nombre" valor={usuario.nombre} />
        <Fila icono="mail" etiqueta="Correo" valor={usuario.email} />
        <Fila icono="shield" etiqueta="Rol" valor={usuario.rol} />
        <Fila icono="eye" etiqueta="Rostro registrado" valor={usuario.tieneRostro ? 'Sí' : 'No'} />
      </Vidrio>

      <Vidrio tinte={pastel.durazno} style={[s.nota, { padding: d.estrecho ? 12 : 14, gap: d.estrecho ? 8 : 10 }]}>
        <Feather name="info" size={d.icono + 2} color="#B47A4C" />
        <Text style={[s.notaTxt, { fontSize: Math.max(d.texto - 1, 12) }]}>Hola, {nombre}. Tus datos se sincronizan con tu cuenta de locker.</Text>
      </Vidrio>

      <Boton
        titulo="Cerrar sesión"
        variante="borde"
        icono="log-out"
        onPress={async () => {
          if (!(await confirmar('Cerrar sesión', 'Se borrarán los datos guardados en este dispositivo.', 'Cerrar sesión'))) return;
          // Este celular deja de recibir notificaciones de la cuenta (si hay red).
          await quitarPush();
          await cerrarSesion();
        }}
      />
    </Pantalla>
  );
}

function Fila({
  icono, etiqueta, valor,
}: { icono: keyof typeof Feather.glyphMap; etiqueta: string; valor: string }) {
  const d = useDiseno();

  return (
    <View style={[s.fila, { gap: d.estrecho ? 7 : 10 }]}>
      <Feather name={icono} size={d.icono} color={colors.verdeOscuro} />
      <Text style={[s.etiqueta, { fontSize: Math.max(d.texto - 1, 12) }]}>{etiqueta}</Text>
      <Text style={[s.valor, { fontSize: Math.max(d.texto - 1, 12) }]}>{valor}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  perfil: { alignItems: 'center', padding: 22, gap: 6 },
  avatar: { width: 78, height: 78, borderRadius: 39, backgroundColor: 'rgba(255,255,255,0.75)', alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  nombre: { fontFamily: font.bold, fontSize: 22, color: colors.texto },
  email: { fontFamily: font.regular, fontSize: 13, color: colors.textoSuave },
  rol: { backgroundColor: 'rgba(255,255,255,0.75)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, marginTop: 8 },
  rolTxt: { fontFamily: font.medium, fontSize: 12, color: colors.verdeOscuro },
  datos: { padding: 16, gap: 14 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  etiqueta: { fontFamily: font.regular, fontSize: 13, color: colors.textoSuave },
  valor: { fontFamily: font.medium, fontSize: 13, color: colors.texto, flex: 1, textAlign: 'right' },
  nota: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 14 },
  notaTxt: { fontFamily: font.regular, fontSize: 13, color: '#8A5B36', flex: 1 },
});
