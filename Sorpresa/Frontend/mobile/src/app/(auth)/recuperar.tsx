import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import Pantalla from '@/components/ui/Pantalla';
import Campo from '@/components/ui/Campo';
import Boton from '@/components/ui/Boton';
import Vidrio from '@/components/ui/Vidrio';
import { restablecerPassword, solicitarRecuperacion } from '@/api/authService';
import { mensajeError } from '@/api/errores';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';
import { AYUDA_PASSWORD, validarPassword } from '@/utils/password';

type Paso = 'correo' | 'codigo' | 'listo';

/** Recuperación de contraseña: el backend envía un código de 6 dígitos válido 15 minutos. */
export default function Recuperar() {
  const router = useRouter();
  const d = useDiseno();
  const [paso, setPaso] = useState<Paso>('correo');
  const [email, setEmail] = useState('');
  const [codigo, setCodigo] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [cargando, setCargando] = useState(false);

  const enviarCodigo = async () => {
    setError('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError('Escribe un correo válido.');
      return;
    }
    setCargando(true);
    try {
      await solicitarRecuperacion(email);
      setAviso('Si el correo está registrado, recibirás un código de 6 dígitos (válido 15 minutos).');
      setPaso('codigo');
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  };

  const restablecer = async () => {
    setError('');
    if (!/^\d{6}$/.test(codigo.trim())) {
      setError('El código tiene 6 dígitos.');
      return;
    }
    const motivo = validarPassword(nueva);
    if (motivo) {
      setError(motivo);
      return;
    }
    if (nueva !== confirmacion) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setCargando(true);
    try {
      await restablecerPassword(email, codigo, nueva);
      setAviso('Contraseña actualizada. Ya puedes iniciar sesión.');
      setPaso('listo');
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  };

  return (
    <Pantalla>
      <Vidrio tinte={pastel.lavanda} style={[s.cabecera, { padding: d.estrecho ? 14 : 18 }]}>
        <Text style={[s.titulo, { fontSize: d.titulo }]}>Recuperar contraseña</Text>
        <Text style={[s.sub, { fontSize: d.texto }]}>
          {paso === 'correo' ? 'Te enviaremos un código a tu correo.' : paso === 'codigo'
            ? 'Escribe el código y tu nueva contraseña.' : 'Listo.'}
        </Text>
      </Vidrio>

      <Vidrio tinte={colors.superficie} style={[s.forma, { padding: d.estrecho ? 14 : 18, gap: d.bajo ? 10 : 14 }]}>
        {paso === 'correo' && (
          <>
            <Campo
              label="Correo"
              keyboardType="email-address"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              testID="recuperar-correo"
            />
            <Boton titulo="Enviar código" icono="send" onPress={enviarCodigo} cargando={cargando} testID="recuperar-enviar" />
          </>
        )}

        {paso === 'codigo' && (
          <>
            <Campo
              label="Código de 6 dígitos"
              keyboardType="number-pad"
              maxLength={6}
              value={codigo}
              onChangeText={setCodigo}
              testID="recuperar-codigo"
            />
            <Campo label="Nueva contraseña" secureTextEntry value={nueva} onChangeText={setNueva} testID="recuperar-nueva" />
            <Campo
              label="Confirmar contraseña"
              secureTextEntry
              value={confirmacion}
              onChangeText={setConfirmacion}
              testID="recuperar-confirmacion"
            />
            <Text style={[s.sub, { fontSize: d.estrecho ? 11 : 12 }]}>{AYUDA_PASSWORD}</Text>
            <Boton titulo="Cambiar contraseña" icono="check" onPress={restablecer} cargando={cargando} testID="recuperar-cambiar" />
            <Boton titulo="Reenviar código" variante="borde" onPress={enviarCodigo} disabled={cargando} />
          </>
        )}

        {!!aviso && <Text style={[s.aviso, { fontSize: d.texto }]}>{aviso}</Text>}
        {!!error && <Text style={[s.error, { fontSize: d.texto }]}>{error}</Text>}

        {paso === 'listo' && (
          <Boton titulo="Ir a iniciar sesión" icono="log-in" onPress={() => router.replace('/login')} testID="recuperar-ir-login" />
        )}
      </Vidrio>

      <Boton titulo="Volver" variante="borde" icono="arrow-left" onPress={() => router.back()} />
    </Pantalla>
  );
}

const s = StyleSheet.create({
  cabecera: { gap: 4 },
  titulo: { fontFamily: font.bold, color: colors.texto },
  sub: { fontFamily: font.regular, color: colors.textoSuave },
  forma: {},
  aviso: { fontFamily: font.regular, color: colors.verdeOscuro },
  error: { fontFamily: font.regular, color: colors.alerta },
});
