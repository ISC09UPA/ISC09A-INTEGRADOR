import { CampoContrasena, validarContrasenaNueva } from '@/components/auth/CampoContrasena';
import { Boton } from '@/components/ui/Botones';
import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ANCHO_MAX_FORMULARIO, estiloCentrado, useBordesSeguros } from '@/hooks/useAcomodo';
import { solicitarRecuperacion } from '../../../services/authService';
import { useSesion } from '../../../store/useSesionStore';
import { hapticoError, hapticoExito } from '../../../utils/haptico';

const EMAIL_REGEXP = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Olvidé mi contraseña": correo → código de 6 dígitos + contraseña nueva (la sesión se abre al terminar). */
export default function Recuperar() {
  const tema = useTema();
  const insets = useSafeAreaInsets();
  const bordes = useBordesSeguros();
  const params = useLocalSearchParams<{ email?: string }>();
  const { usuario, restablecerContrasena } = useSesion();

  const [paso, setPaso] = useState<'correo' | 'codigo'>('correo');
  const [correo, setCorreo] = useState(params.email ?? '');
  const [codigo, setCodigo] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [espera, setEspera] = useState(0);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  if (usuario) return <Redirect href="/(tabs)/inicio" />;

  async function pedirCodigo() {
    setError(null);
    if (!EMAIL_REGEXP.test(correo.trim())) {
      setError('Escribe un correo válido.');
      hapticoError();
      return;
    }
    setCargando(true);
    try {
      const r = await solicitarRecuperacion(correo);
      setAviso(r.mensaje);
      setEspera(r.reenviarEnSegundos);
      setPaso('codigo');
    } catch (e) {
      hapticoError();
      setError(e instanceof Error ? e.message : 'No se pudo enviar el código.');
    } finally {
      setCargando(false);
    }
  }

  async function cambiar() {
    setError(null);
    if (!/^[0-9]{6}$/.test(codigo)) {
      setError('El código son 6 dígitos.');
      hapticoError();
      return;
    }
    const errorNueva = validarContrasenaNueva(nueva, confirmacion);
    if (errorNueva) {
      setError(errorNueva);
      hapticoError();
      return;
    }
    setCargando(true);
    try {
      await restablecerContrasena(correo, codigo, nueva);
      hapticoExito(); // la sesión abierta dispara el <Redirect>
    } catch (e) {
      hapticoError();
      setError(e instanceof Error ? e.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setCargando(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-surface" style={bordes}>
      <ScrollView contentContainerStyle={{ ...estiloCentrado(ANCHO_MAX_FORMULARIO), paddingBottom: insets.bottom + 24 }}>
        <View className="flex-row items-center gap-2 px-2 pt-2">
          <Pressable
            onPress={() => (paso === 'codigo' ? setPaso('correo') : router.back())}
            accessibilityRole="button"
            accessibilityLabel="Volver"
            className="h-10 w-10 items-center justify-center"
          >
            <MaterialIcons name="arrow-back" size={24} color={tema.onSurface} />
          </Pressable>
          <Text className="text-headline-sm text-on-surface">Recuperar contraseña</Text>
        </View>

        <View className="gap-3 px-gutter-mobile pt-4">
          {paso === 'correo' ? (
            <>
              <Text className="text-body-md text-on-surface-variant">
                Escribe el correo de tu cuenta y te mandamos un código de 6 dígitos.
              </Text>
              <View>
                <Text className="mb-1 text-label-lg text-on-surface-variant">Correo electrónico</Text>
                <TextInput
                  value={correo}
                  onChangeText={setCorreo}
                  placeholder="correo@ejemplo.com"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoComplete="email"
                  accessibilityLabel="Correo electrónico"
                  className="rounded-xl bg-surface-container-lowest px-4 py-3 text-body-md text-on-surface min-h-[48px]"
                  placeholderTextColor={tema.onSurfaceVariant}
                />
              </View>
            </>
          ) : (
            <>
              {aviso && (
                <View className="rounded-xl bg-primary-container px-3 py-2.5">
                  <Text className="text-body-sm text-on-primary-container">{aviso}</Text>
                </View>
              )}
              <View>
                <Text className="mb-1 text-label-lg text-on-surface-variant">Código de 6 dígitos</Text>
                <TextInput
                  value={codigo}
                  onChangeText={(t) => setCodigo(t.replace(/[^0-9]/g, '').slice(0, 6))}
                  placeholder="000000"
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  maxLength={6}
                  accessibilityLabel="Código de 6 dígitos"
                  className="rounded-xl bg-surface-container-lowest px-4 py-3 text-title-md tracking-[8px] text-on-surface min-h-[48px]"
                  placeholderTextColor={tema.onSurfaceVariant}
                />
              </View>
              <CampoContrasena
                etiqueta="Contraseña nueva (mínimo 8 caracteres)"
                valor={nueva}
                onCambiar={setNueva}
                autoComplete="new-password"
              />
              <CampoContrasena
                etiqueta="Repite la contraseña nueva"
                valor={confirmacion}
                onCambiar={setConfirmacion}
                autoComplete="new-password"
              />
            </>
          )}

          {error && (
            <View className="rounded-xl bg-error-container px-3 py-2.5">
              <Text className="text-body-sm text-on-error-container">{error}</Text>
            </View>
          )}

          {paso === 'correo' ? (
            <Boton texto="Enviar código" onPress={() => void pedirCodigo()} cargando={cargando} className="mt-2" />
          ) : (
            <>
              <Boton texto="Cambiar contraseña" onPress={() => void cambiar()} cargando={cargando} className="mt-2" />
              <Pressable
                onPress={() => void pedirCodigo()}
                disabled={espera > 0 || cargando}
                className="min-h-[44px] items-center justify-center"
                accessibilityRole="button"
              >
                <Text className={`text-label-lg ${espera > 0 ? 'text-on-surface-variant' : 'text-primary'}`}>
                  {espera > 0 ? `Pedir otro código en ${espera} s` : 'Pedir otro código'}
                </Text>
              </Pressable>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
