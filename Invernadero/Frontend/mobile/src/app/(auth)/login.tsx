import { CampoContrasena } from '@/components/auth/CampoContrasena';

import { Boton } from '@/components/ui/Botones';
import { ANCHO_MAX_FORMULARIO, estiloCentrado, useBordesSeguros } from '@/hooks/useAcomodo';
import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { Link, Redirect, router } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { CorreoNoVerificadoError } from '../../../services/authService';
import { useSesion } from '../../../store/useSesionStore';
import { hapticoError, hapticoExito } from '../../../utils/haptico';

const EMAIL_REGEXP = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login() {
  const tema = useTema();
  const bordes = useBordesSeguros();
  const { usuario, iniciarSesion } = useSesion();

  const [correo, setCorreo] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [errores, setErrores] = useState<{
    correo?: string;
    contrasena?: string;
    general?: string;
  }>({});
  const [cargando, setCargando] = useState(false);

  if (usuario) return <Redirect href="/(tabs)/inicio" />;

  async function entrar(email = correo, pass = contrasena) {
    setErrores({});

    if (!EMAIL_REGEXP.test(email.trim()) || pass.length < 1) {
      setErrores({ general: 'Correo o contraseña incompletos.' });
      hapticoError();
      return;
    }

    setCargando(true);

    try {
      await iniciarSesion(email.trim(), pass);

      // La sesión en el store dispara el <Redirect> hacia (tabs).
      hapticoExito();
    } catch (e) {
      hapticoError();
      if (e instanceof CorreoNoVerificadoError) {
        // Cuenta sin verificar: a la pantalla del código (puede pedir uno nuevo de inmediato)
        router.push({ pathname: '/(auth)/verificar', params: { email: e.email, espera: '0' } });
        return;
      }
      setErrores({
        general: e instanceof Error
          ? e.message
          : 'No se pudo iniciar sesión.',
      });
    } finally {
      setCargando(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      className="flex-1 bg-surface"
      style={bordes}
    >
      {/* Con scroll: en horizontal el formulario no cabe en la altura */}
      <ScrollView contentContainerStyle={{ ...estiloCentrado(ANCHO_MAX_FORMULARIO), flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
        <View className="justify-center px-gutter-mobile py-8">
          <View className="mb-8 items-center gap-2">
            <View className="h-16 w-16 items-center justify-center rounded-2xl bg-primary-container">
              <MaterialIcons name="eco" size={34} color={tema.primary} />
            </View>

            <Text
              className="text-headline-lg-mobile text-on-surface"
              style={{ fontWeight: '700' }}
            >
              RiegoSmart IA
            </Text>

            <Text className="text-body-md text-on-surface-variant">
              Invernadero Inteligente
            </Text>
          </View>

          <View className="gap-3">
            <View>
              <Text className="mb-1 text-label-lg text-on-surface-variant">
                Correo electrónico
              </Text>

              <TextInput
                value={correo}
                onChangeText={setCorreo}
                placeholder="correo@ejemplo.com"
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
                accessibilityLabel="Correo electrónico"
                className={`rounded-xl bg-surface-container-lowest px-4 py-3 text-body-md text-on-surface min-h-[48px] ${errores.correo ? 'border border-error' : ''}`}
                placeholderTextColor={tema.onSurfaceVariant}
              />

              {errores.correo && (
                <Text className="text-label-md text-error">
                  {errores.correo}
                </Text>
              )}
            </View>

            <CampoContrasena
              etiqueta="Contraseña"
              valor={contrasena}
              onCambiar={setContrasena}
              autoComplete="password"
              maxLength={128}
              error={errores.contrasena}
            />

            {errores.general && (
              <View className="rounded-xl bg-error-container px-3 py-2.5">
                <Text className="text-body-sm text-on-error-container">
                  {errores.general}
                </Text>
              </View>
            )}

            <Boton
              texto="Iniciar sesión"
              onPress={() => void entrar()}
              cargando={cargando}
              className="mt-2"
            />

            <Link href={{ pathname: '/(auth)/recuperar', params: { email: correo.trim() } }} asChild>
              <Pressable
                className="min-h-[44px] items-center justify-center"
                accessibilityRole="link"
                accessibilityLabel="Olvidé mi contraseña"
              >
                <Text className="text-label-lg text-primary" style={{ fontWeight: '600' }}>
                  ¿Olvidaste tu contraseña?
                </Text>
              </Pressable>
            </Link>

            <View className="flex-row items-center justify-center">
              <Text className="text-body-sm text-on-surface-variant">
                ¿No tienes cuenta?
              </Text>
              <Link href="/(auth)/registro" asChild>
                <Pressable
                  className="min-h-[44px] justify-center px-2"
                  accessibilityRole="link"
                  accessibilityLabel="Crear cuenta"
                >
                  <Text className="text-label-lg text-primary" style={{ fontWeight: '600' }}>
                    Crear cuenta
                  </Text>
                </Pressable>
              </Link>
            </View>
          </View>

        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
