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
  type TextInputProps,
  View,
} from 'react-native';
import { useSesion } from '../../../store/useSesionStore';
import { hapticoError, hapticoExito } from '../../../utils/haptico';

const EMAIL_REGEXP = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_CONTRASENA = 8;
const MAX_CONTRASENA = 128;

type Errores = {
  nombre?: string;
  correo?: string;
  contrasena?: string;
  confirmar?: string;
  general?: string;
};

interface CampoProps extends TextInputProps {
  etiqueta: string;
  error?: string;
  colorPlaceholder: string;
}

/** Campo de texto con etiqueta y mensaje de error (mismo estilo que el login). */
function Campo({ etiqueta, error, colorPlaceholder, ...props }: CampoProps) {
  return (
    <View>
      <Text className="mb-1 text-label-lg text-on-surface-variant">{etiqueta}</Text>
      <TextInput
        accessibilityLabel={etiqueta}
        placeholderTextColor={colorPlaceholder}
        className={`rounded-xl bg-surface-container-lowest px-4 py-3 text-body-md text-on-surface min-h-[48px] ${error ? 'border border-error' : ''}`}
        {...props}
      />
      {error && <Text className="text-label-md text-error">{error}</Text>}
    </View>
  );
}

export default function Registro() {
  const tema = useTema();
  const bordes = useBordesSeguros();
  const { usuario, registrar } = useSesion();

  const [nombre, setNombre] = useState('');
  const [correo, setCorreo] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [errores, setErrores] = useState<Errores>({});
  const [cargando, setCargando] = useState(false);

  if (usuario) return <Redirect href="/(tabs)/inicio" />;

  async function crearCuenta() {
    const nuevos: Errores = {};
    if (!nombre.trim()) nuevos.nombre = 'Escribe tu nombre.';
    else if (nombre.trim().length > 80) nuevos.nombre = 'El nombre admite máximo 80 caracteres.';
    if (!EMAIL_REGEXP.test(correo.trim())) nuevos.correo = 'Escribe un correo válido.';
    if (contrasena.length < MIN_CONTRASENA)
      nuevos.contrasena = `La contraseña es muy corta: mínimo ${MIN_CONTRASENA} caracteres.`;
    else if (contrasena.length > MAX_CONTRASENA)
      nuevos.contrasena = `La contraseña admite máximo ${MAX_CONTRASENA} caracteres.`;
    if (confirmar !== contrasena) nuevos.confirmar = 'Las contraseñas no coinciden.';
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0) {
      hapticoError();
      return;
    }

    setCargando(true);
    try {
      const pendiente = await registrar(nombre, correo, contrasena);
      hapticoExito();
      // La cuenta queda pendiente: se entra al escribir el código que llegó al correo
      router.replace({
        pathname: '/(auth)/verificar',
        params: { email: pendiente.email, espera: String(pendiente.reenviarEnSegundos) },
      });
    } catch (e) {
      hapticoError();
      setErrores({ general: e instanceof Error ? e.message : 'No se pudo crear la cuenta.' });
    } finally {
      setCargando(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-surface" style={bordes}>
      <ScrollView
        contentContainerStyle={{ ...estiloCentrado(ANCHO_MAX_FORMULARIO), flexGrow: 1, justifyContent: 'center' }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="px-gutter-mobile py-8">
          <View className="mb-8 items-center gap-2">
            <View className="h-16 w-16 items-center justify-center rounded-2xl bg-primary-container">
              <MaterialIcons name="person-add" size={32} color={tema.primary} />
            </View>
            <Text className="text-headline-lg-mobile text-on-surface" style={{ fontWeight: '700' }}>
              Crear cuenta
            </Text>
            <Text className="text-center text-body-md text-on-surface-variant">
              Te enviaremos un código a tu correo para activar la cuenta. Las cuentas nuevas entran como
              visitante (solo ver); un administrador puede darte permisos para controlar el invernadero.
            </Text>
          </View>

          <View className="gap-3">
            <Campo
              etiqueta="Nombre completo"
              value={nombre}
              onChangeText={setNombre}
              placeholder="Tu nombre"
              autoComplete="name"
              maxLength={80}
              error={errores.nombre}
              colorPlaceholder={tema.onSurfaceVariant}
            />
            <Campo
              etiqueta="Correo electrónico"
              value={correo}
              onChangeText={setCorreo}
              placeholder="correo@ejemplo.com"
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              maxLength={120}
              error={errores.correo}
              colorPlaceholder={tema.onSurfaceVariant}
            />
            <CampoContrasena
              etiqueta="Contraseña"
              valor={contrasena}
              onCambiar={setContrasena}
              placeholder={`Mínimo ${MIN_CONTRASENA} caracteres`}
              autoComplete="new-password"
              maxLength={MAX_CONTRASENA}
              error={errores.contrasena}
            />
            <CampoContrasena
              etiqueta="Confirmar contraseña"
              valor={confirmar}
              onCambiar={setConfirmar}
              placeholder="Repite la contraseña"
              autoComplete="new-password"
              maxLength={MAX_CONTRASENA}
              error={errores.confirmar}
            />

            {errores.general && (
              <View className="rounded-xl bg-error-container px-3 py-2.5">
                <Text className="text-body-sm text-on-error-container">{errores.general}</Text>
              </View>
            )}

            <Boton texto="Registrarme" onPress={() => void crearCuenta()} cargando={cargando} className="mt-2" />

            <Link href="/(auth)/login" asChild>
              <Pressable className="min-h-[44px] items-center justify-center" accessibilityRole="button">
                <Text className="text-label-lg text-primary" style={{ fontWeight: '600' }}>
                  ¿Ya tienes cuenta? Inicia sesión
                </Text>
              </Pressable>
            </Link>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
