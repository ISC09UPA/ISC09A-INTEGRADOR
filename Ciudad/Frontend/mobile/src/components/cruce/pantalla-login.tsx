import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Boton } from '@/components/cruce/boton';
import { Icono } from '@/components/cruce/icono';
import { API_URL, NOMBRE_CRUCE, UBICACION_CRUCE } from '@/constants/api';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { useSesion } from '@/hooks/use-sesion';
import { mensajeDeError } from '@/services/api-cruce';

/** Inicio de sesion: administrador (todo) u operador (monitoreo y emergencias). */
export function PantallaLogin() {
  const c = useCruceTheme();
  const { iniciarSesion, aviso } = useSesion();
  const [usuario, setUsuario] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [verContrasena, setVerContrasena] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listo = usuario.trim().length > 0 && contrasena.length > 0;

  const entrar = async () => {
    if (!listo || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await iniciarSesion(usuario, contrasena);
    } catch (e) {
      setError(mensajeDeError(e));
      setEnviando(false);
    }
  };

  const estiloCampo = [styles.campo, { backgroundColor: c.superficieAlterna, borderColor: c.borde, color: c.texto }];

  return (
    <SafeAreaView style={[styles.raiz, { backgroundColor: c.fondo }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.raiz}>
        <ScrollView contentContainerStyle={styles.contenido} keyboardShouldPersistTaps="handled">
          <View style={[styles.banda, { backgroundColor: c.marca }]}>
            <View style={styles.logo} aria-hidden>
              {[16, 26, 36].map((alto) => (
                <View key={alto} style={{ width: 8, height: alto, borderRadius: 4, backgroundColor: c.acento }} />
              ))}
            </View>
            <Text style={[styles.marca, { color: c.marcaTexto }]}>
              VÍA<Text style={{ color: c.acento }}>CLARA</Text>
            </Text>
            <Text style={[styles.lema, { color: c.marcaTextoSuave }]}>MOVILIDAD INTELIGENTE</Text>
            <Text style={[styles.cruce, { color: c.marcaTextoSuave }]}>
              {NOMBRE_CRUCE} · {UBICACION_CRUCE}
            </Text>
          </View>

          <View style={[styles.tarjeta, { backgroundColor: c.superficie, borderColor: c.borde }]}>
            <Text accessibilityRole="header" style={[styles.titulo, { color: c.texto }]}>
              Iniciar sesión
            </Text>

            {aviso ? (
              <View style={[styles.mensaje, { backgroundColor: c.avisoFondo }]}>
                <Text style={[styles.mensajeTexto, { color: c.avisoTexto }]}>{aviso}</Text>
              </View>
            ) : null}

            <View style={styles.grupo}>
              <Text style={[styles.etiqueta, { color: c.textoSuave }]}>Usuario</Text>
              <TextInput
                value={usuario}
                onChangeText={setUsuario}
                placeholder="admin u operador"
                placeholderTextColor={c.textoTenue}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                returnKeyType="next"
                accessibilityLabel="Usuario"
                style={estiloCampo}
              />
            </View>

            <View style={styles.grupo}>
              <Text style={[styles.etiqueta, { color: c.textoSuave }]}>Contraseña</Text>
              <View>
                <TextInput
                  value={contrasena}
                  onChangeText={setContrasena}
                  placeholder="••••••••"
                  placeholderTextColor={c.textoTenue}
                  secureTextEntry={!verContrasena}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="current-password"
                  textContentType="password"
                  returnKeyType="go"
                  onSubmitEditing={entrar}
                  accessibilityLabel="Contraseña"
                  style={[estiloCampo, styles.campoConBoton]}
                />
                <Text
                  accessibilityRole="button"
                  accessibilityLabel={verContrasena ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  onPress={() => setVerContrasena((v) => !v)}
                  style={[styles.ver, { color: c.acentoTexto }]}>
                  {verContrasena ? 'Ocultar' : 'Mostrar'}
                </Text>
              </View>
            </View>

            {error ? (
              <View accessibilityRole="alert" style={[styles.mensaje, { backgroundColor: c.peligroFondo }]}>
                <Icono nombre="alerta" color={c.peligroTexto} tamano={16} />
                <Text style={[styles.mensajeTexto, { color: c.peligroTexto }]}>{error}</Text>
              </View>
            ) : null}

            <Boton titulo="Entrar" icono="flecha" onPress={entrar} cargando={enviando} deshabilitado={!listo} />
          </View>

          <Text style={[styles.pie, { color: c.textoTenue }]}>
            No necesitas cuenta para ver el cruce ni el tráfico. Esta entrada es solo para el personal: el
            administrador controla el cruce y los usuarios; el operador monitorea y atiende emergencias.
            {'\n'}Servidor: {API_URL}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  raiz: {
    flex: 1,
  },
  contenido: {
    flexGrow: 1,
    justifyContent: 'center',
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    padding: 20,
    gap: 16,
  },
  banda: {
    borderRadius: Radio.grande,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 6,
  },
  logo: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
    height: 36,
    marginBottom: 8,
  },
  marca: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 2,
  },
  lema: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2.4,
  },
  cruce: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 6,
  },
  tarjeta: {
    borderRadius: Radio.grande,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    gap: 16,
  },
  titulo: {
    fontSize: 22,
    fontWeight: '800',
  },
  grupo: {
    gap: 6,
  },
  etiqueta: {
    fontSize: 13,
    fontWeight: '700',
  },
  campo: {
    minHeight: 50,
    borderRadius: Radio.medio,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  campoConBoton: {
    paddingRight: 84,
  },
  ver: {
    position: 'absolute',
    right: 14,
    top: 0,
    bottom: 0,
    textAlignVertical: 'center',
    lineHeight: 50,
    fontSize: 14,
    fontWeight: '700',
  },
  mensaje: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: Radio.medio,
  },
  mensajeTexto: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
  },
  pie: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
});
