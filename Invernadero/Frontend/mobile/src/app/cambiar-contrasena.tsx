import { CampoContrasena, validarContrasenaNueva } from '@/components/auth/CampoContrasena';
import { Boton } from '@/components/ui/Botones';
import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ANCHO_MAX_FORMULARIO, estiloCentrado, useBordesSeguros } from '@/hooks/useAcomodo';
import { useSesion } from '../../store/useSesionStore';
import { hapticoError, hapticoExito } from '../../utils/haptico';

/** Perfil → Cambiar contraseña: pide la actual; las sesiones de otros teléfonos se cierran. */
export default function CambiarContrasena() {
  const tema = useTema();
  const insets = useSafeAreaInsets();
  const bordes = useBordesSeguros();
  const cambiar = useSesion((s) => s.cambiarContrasena);

  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [errores, setErrores] = useState<{ actual?: string; nueva?: string; general?: string }>({});
  const [listo, setListo] = useState(false);
  const [cargando, setCargando] = useState(false);

  async function guardar() {
    const errorNueva = validarContrasenaNueva(nueva, confirmacion);
    const nuevos = { actual: actual ? undefined : 'Escribe tu contraseña actual.', nueva: errorNueva };
    setErrores(nuevos);
    if (nuevos.actual || nuevos.nueva) {
      hapticoError();
      return;
    }
    setCargando(true);
    try {
      await cambiar(actual, nueva);
      hapticoExito();
      setListo(true);
      setActual('');
      setNueva('');
      setConfirmacion('');
    } catch (e) {
      hapticoError();
      setErrores({ general: e instanceof Error ? e.message : 'No se pudo cambiar la contraseña.' });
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
      <ScrollView contentContainerStyle={{ ...estiloCentrado(ANCHO_MAX_FORMULARIO), paddingBottom: insets.bottom + 24 }}>
        <View className="flex-row items-center gap-2 px-2 pt-2">
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Volver"
            className="h-10 w-10 items-center justify-center"
          >
            <MaterialIcons name="arrow-back" size={24} color={tema.onSurface} />
          </Pressable>
          <Text className="text-headline-sm text-on-surface">Cambiar contraseña</Text>
        </View>

        <View className="gap-3 px-gutter-mobile pt-4">
          <Text className="text-body-sm text-on-surface-variant">
            Al cambiarla se cierra la sesión en tus otros teléfonos. En este sigues dentro.
          </Text>

          <CampoContrasena etiqueta="Contraseña actual" valor={actual} onCambiar={setActual} error={errores.actual} />
          <CampoContrasena
            etiqueta="Contraseña nueva (mínimo 8 caracteres)"
            valor={nueva}
            onCambiar={setNueva}
            autoComplete="new-password"
            error={errores.nueva}
          />
          <CampoContrasena
            etiqueta="Repite la contraseña nueva"
            valor={confirmacion}
            onCambiar={setConfirmacion}
            autoComplete="new-password"
          />

          {errores.general && (
            <View className="rounded-xl bg-error-container px-3 py-2.5">
              <Text className="text-body-sm text-on-error-container">{errores.general}</Text>
            </View>
          )}
          {listo && (
            <View className="rounded-xl bg-primary-container px-3 py-2.5" accessibilityLiveRegion="polite">
              <Text className="text-body-sm text-on-primary-container">Listo: tu contraseña cambió.</Text>
            </View>
          )}

          <Boton texto="Guardar contraseña" onPress={() => void guardar()} cargando={cargando} className="mt-2" />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
