import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import Vidrio from '@/components/ui/Vidrio';
import { useAuth } from '@/context/AuthContext';
import { modoVista } from '@/constants/demo';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';

export default function Encabezado({ etiqueta }: { etiqueta: string }) {
  const { usuario } = useAuth();
  const router = useRouter();
  const d = useDiseno();
  const nombre = usuario?.nombre.split(' ')[0] ?? 'María';

  return (
    <View style={[s.fila, { gap: d.espacio }]}>
      <View style={[s.textos, { gap: d.bajo ? 8 : 10 }]}>
        <Text style={s.etiqueta}>{etiqueta}</Text>
        <Text style={[s.saludo, { fontSize: d.titulo - 2, lineHeight: Math.round((d.titulo - 2) * 1.2) }]}>Hola, {nombre}</Text>
        {modoVista && (
          <View style={[s.preview, { marginTop: d.bajo ? 2 : 4 }]}>
            <Text style={s.previewTxt}>Vista previa</Text>
          </View>
        )}
      </View>
      <Pressable onPress={() => router.push('/perfil')}>
        <Vidrio tinte={pastel.menta} estilo="clear" style={[s.avatar, { width: d.estrecho ? 42 : 46, height: d.estrecho ? 42 : 46, borderRadius: d.estrecho ? 21 : 23 }]}>
          <Feather name="user" size={d.icono + 2} color={colors.verdeOscuro} />
        </Vidrio>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  fila: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  textos: { flex: 1 },
  etiqueta: { fontFamily: font.medium, fontSize: 11, letterSpacing: 1.5, color: colors.textoSuave },
  saludo: { fontFamily: font.bold, color: colors.texto },
  preview: { alignSelf: 'flex-start', backgroundColor: pastel.cielo, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  previewTxt: { fontFamily: font.medium, fontSize: 11, color: colors.verdeOscuro },
  avatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
});
