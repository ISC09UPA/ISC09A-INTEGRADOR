import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import Pantalla from '@/components/ui/Pantalla';
import Campo from '@/components/ui/Campo';
import Boton from '@/components/ui/Boton';
import Vidrio from '@/components/ui/Vidrio';
import { useAuth } from '@/context/AuthContext';
import { useDiseno } from '@/hooks/useDiseno';
import { mensajeError } from '@/api/errores';
import SelectorFoto from '@/components/auth/SelectorFoto';
import { colors, font, pastel } from '@/constants/tokens';
import type { FotoAdjunto } from '@/types';
import { AYUDA_PASSWORD, validarPassword } from '@/utils/password';

export default function Registro() {
  const { registrarse } = useAuth();
  const router = useRouter();
  const d = useDiseno();
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [foto, setFoto] = useState<FotoAdjunto | null>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  const crear = async () => {
    setError('');
    if (!nombre.trim() || !email.trim()) {
      setError('Escribe tu nombre y tu correo.');
      return;
    }
    const motivo = validarPassword(password);
    if (motivo) {
      setError(motivo);
      return;
    }
    setCargando(true);
    try {
      await registrarse(nombre, email, password, foto);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  };

  return (
    <Pantalla>
      <Vidrio tinte={pastel.cielo} style={[s.cabecera, { padding: d.estrecho ? 14 : 18 }]}>
        <Text style={[s.titulo, { fontSize: d.titulo }]}>Crear cuenta</Text>
        <Text style={[s.sub, { fontSize: d.texto }]}>Tus datos y tu locker están listos.</Text>
      </Vidrio>

      <Vidrio
        tinte={colors.superficie}
        style={[s.forma, { padding: d.estrecho ? 14 : 18, gap: d.bajo ? 10 : 14 }]}
      >
        <Campo label="Nombre" autoCapitalize="words" value={nombre} onChangeText={setNombre} />
        <Campo label="Correo" keyboardType="email-address" value={email} onChangeText={setEmail} />
        <Campo label="Contraseña" secureTextEntry value={password} onChangeText={setPassword} />
        <Text style={[s.sub, { fontSize: d.estrecho ? 11 : 12 }]}>{AYUDA_PASSWORD}</Text>
        <SelectorFoto
          titulo="Fotografía"
          descripcion="Si la agregas, podrás iniciar sesión con tu rostro."
          foto={foto}
          onCambiar={setFoto}
        />
        {!!error && (
          <Vidrio tinte={pastel.rosa} style={s.error}>
            <Text style={s.errorTexto}>{error}</Text>
          </Vidrio>
        )}
        <Boton titulo="Registrarme" onPress={crear} cargando={cargando} />
      </Vidrio>

      <Pressable onPress={() => router.back()} style={s.linkBoton}>
        <Text style={[s.link, { fontSize: d.texto }]}>Ya tengo cuenta</Text>
      </Pressable>
    </Pantalla>
  );
}

const s = StyleSheet.create({
  cabecera: { gap: 4 },
  titulo: { fontFamily: font.bold, color: colors.texto },
  sub: { fontFamily: font.regular, color: colors.textoSuave },
  forma: { gap: 14 },
  error: { padding: 12 },
  errorTexto: { fontFamily: font.regular, fontSize: 13, color: colors.alerta },
  linkBoton: { paddingVertical: 6, alignItems: 'center' },
  link: { fontFamily: font.medium, color: colors.verdeOscuro, textAlign: 'center' },
});
