import { Pressable, StyleSheet, Text } from 'react-native';
import Vidrio from '@/components/ui/Vidrio';
import { useModo, type Modo } from '@/context/ModoContext';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';

const opciones: { valor: Modo; texto: string }[] = [
  { valor: 'usuario', texto: 'Usuario' },
  { valor: 'admin', texto: 'Administrador' },
];

export default function RoleToggle() {
  const { modo, setModo } = useModo();
  const d = useDiseno();

  return (
    <Vidrio tinte={pastel.cielo} style={s.contenedor}>
      {opciones.map((o) => {
        const activo = modo === o.valor;
        return (
          <Pressable
            key={o.valor}
            style={[s.opcion, { paddingVertical: d.bajo ? 8 : 10 }, activo && s.activa]}
            onPress={() => setModo(o.valor)}
          >
            <Text style={[s.txt, { fontSize: d.estrecho ? 13 : 14 }, activo && s.txtActivo]}>{o.texto}</Text>
          </Pressable>
        );
      })}
    </Vidrio>
  );
}

const s = StyleSheet.create({
  contenedor: { flexDirection: 'row', padding: 4, gap: 2 },
  opcion: { flex: 1, paddingVertical: 11, borderRadius: 16, alignItems: 'center' },
  activa: { backgroundColor: 'rgba(255,255,255,0.78)' },
  txt: { fontFamily: font.medium, fontSize: 14, color: colors.textoSuave },
  txtActivo: { color: colors.verdeOscuro },
});
