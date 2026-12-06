import { Boton } from '@/components/ui/Botones';
import { ANCHO_MAX_FORMULARIO, estiloCentrado, useBordesSeguros } from '@/hooks/useAcomodo';
import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { Link, Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import { EsperaReenvioError, reenviarCodigo } from '../../../services/authService';
import { useSesion } from '../../../store/useSesionStore';
import { hapticoError, hapticoExito } from '../../../utils/haptico';

const DIGITOS = 6;

/**
 * "Verifica tu correo": se llega desde el registro (con el código recién enviado) o desde el login
 * cuando la cuenta aún no está verificada. Al escribir los 6 dígitos se verifica y entra directo.
 */
export default function VerificarCorreo() {
  const tema = useTema();
  const bordes = useBordesSeguros();
  const { usuario, verificarCorreo } = useSesion();
  const params = useLocalSearchParams<{ email?: string; espera?: string }>();
  const email = typeof params.email === 'string' ? params.email : '';

  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [reenviando, setReenviando] = useState(false);
  const [segundos, setSegundos] = useState(() => Math.max(0, Number(params.espera) || 0));
  const [enfocado, setEnfocado] = useState(false);
  const entrada = useRef<TextInputInstance>(null);

  // Cuenta regresiva para "Reenviar código"
  const hayEspera = segundos > 0;
  useEffect(() => {
    if (!hayEspera) return;
    const intervalo = setInterval(() => setSegundos((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(intervalo);
  }, [hayEspera]);

  if (usuario) return <Redirect href="/(tabs)/inicio" />;
  if (!email) return <Redirect href="/(auth)/login" />;

  async function verificar(valor = codigo) {
    if (cargando) return;
    if (valor.length !== DIGITOS) {
      setError('Escribe los 6 dígitos del código.');
      hapticoError();
      return;
    }
    setError(null);
    setAviso(null);
    setCargando(true);
    try {
      await verificarCorreo(email, valor);
      // La sesión en el store dispara el <Redirect> hacia (tabs).
      hapticoExito();
    } catch (e) {
      hapticoError();
      setCodigo('');
      setError(e instanceof Error ? e.message : 'No se pudo verificar el código.');
      entrada.current?.focus();
    } finally {
      setCargando(false);
    }
  }

  async function reenviar() {
    if (hayEspera || reenviando) return;
    setError(null);
    setAviso(null);
    setReenviando(true);
    try {
      const pendiente = await reenviarCodigo(email);
      setCodigo('');
      setSegundos(pendiente.reenviarEnSegundos || 60);
      setAviso('Te enviamos un código nuevo. Revisa tu bandeja de entrada y la de spam.');
      hapticoExito();
    } catch (e) {
      hapticoError();
      if (e instanceof EsperaReenvioError) setSegundos(e.segundos);
      setError(e instanceof Error ? e.message : 'No se pudo enviar el código.');
    } finally {
      setReenviando(false);
    }
  }

  // Android: si el campo ya tiene foco pero el teclado se cerró (botón atrás), focus() no lo reabre.
  function reabrirTeclado() {
    const campo = entrada.current;
    if (Platform.OS !== 'android' || !campo?.isFocused() || Keyboard.isVisible()) return;
    campo.blur();
    setTimeout(() => campo.focus(), 50);
  }

  function cambiarCodigo(texto: string) {
    const limpio = texto.replace(/\D/g, '').slice(0, DIGITOS);
    setCodigo(limpio);
    if (error) setError(null);
    if (limpio.length === DIGITOS) void verificar(limpio);
  }

  const minutos = Math.floor(segundos / 60);
  const textoEspera = `${minutos}:${String(segundos % 60).padStart(2, '0')}`;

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
              <MaterialIcons name="mark-email-unread" size={32} color={tema.primary} />
            </View>
            <Text className="text-headline-lg-mobile text-on-surface" style={{ fontWeight: '700' }}>
              Verifica tu correo
            </Text>
            <Text className="text-center text-body-md text-on-surface-variant">
              Escribe el código de 6 dígitos que enviamos a
            </Text>
            <Text className="text-center text-body-md text-on-surface" style={{ fontWeight: '600' }}>
              {email}
            </Text>
            <Text className="text-center text-body-sm text-on-surface-variant">
              El código vence en 15 minutos.
            </Text>
          </View>

          <View className="gap-3">
            {/*
              Seis casillas solo de dibujo (pointerEvents="none") y, ENCIMA, el TextInput real del mismo tamaño
              con texto y cursor transparentes: el toque cae directo en el campo. Antes estaba oculto en 1x1 con
              opacity 0 y Android no le entregaba el foco ni el texto. Así también funcionan pegar y autocompletar.
            */}
            <View className="relative">
              <View pointerEvents="none" className="flex-row justify-between gap-2">
                {Array.from({ length: DIGITOS }, (_, i) => {
                  const activa = enfocado && i === Math.min(codigo.length, DIGITOS - 1);
                  const borde = error ? 'border-error' : activa ? 'border-primary' : 'border-outline-variant';
                  return (
                    <View
                      key={i}
                      className={`h-14 flex-1 items-center justify-center rounded-xl border-2 bg-surface-container-lowest ${borde}`}
                    >
                      <Text className="text-headline-md text-on-surface" style={{ fontWeight: '700' }}>
                        {codigo[i] ?? ''}
                      </Text>
                    </View>
                  );
                })}
              </View>
              <TextInput
                ref={entrada}
                value={codigo}
                onChangeText={cambiarCodigo}
                onFocus={() => setEnfocado(true)}
                onBlur={() => setEnfocado(false)}
                onPressIn={reabrirTeclado}
                keyboardType="number-pad"
                inputMode="numeric"
                textContentType="oneTimeCode"
                autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
                importantForAutofill="yes"
                autoCorrect={false}
                spellCheck={false}
                // Sin maxLength: al pegar "123 456" primero se limpian los espacios y luego se corta a 6
                autoFocus
                editable={!cargando}
                accessibilityLabel="Código de verificación de 6 dígitos"
                // Texto, cursor y selección invisibles (no caretHidden: en Android puede quitar el menú Pegar)
                cursorColor="transparent"
                selectionColor="transparent"
                underlineColorAndroid="transparent"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  color: 'transparent',
                  backgroundColor: 'transparent',
                  fontSize: 16,
                  textAlign: 'center',
                }}
              />
            </View>

            {error && (
              <View className="rounded-xl bg-error-container px-3 py-2.5">
                <Text className="text-body-sm text-on-error-container">{error}</Text>
              </View>
            )}
            {aviso && !error && (
              <View className="rounded-xl bg-primary-container px-3 py-2.5">
                <Text className="text-body-sm text-on-primary-container">{aviso}</Text>
              </View>
            )}

            <Boton
              texto="Verificar"
              onPress={() => void verificar()}
              cargando={cargando}
              deshabilitado={codigo.length !== DIGITOS}
              className="mt-2"
            />

            <Pressable
              onPress={() => void reenviar()}
              disabled={hayEspera || reenviando}
              className="min-h-[44px] items-center justify-center"
              accessibilityRole="button"
              accessibilityState={{ disabled: hayEspera || reenviando }}
            >
              <Text
                className={`text-label-lg ${hayEspera || reenviando ? 'text-on-surface-variant' : 'text-primary'}`}
                style={{ fontWeight: '600' }}
              >
                {reenviando
                  ? 'Enviando código…'
                  : hayEspera
                    ? `Reenviar código en ${textoEspera}`
                    : '¿No te llegó? Reenviar código'}
              </Text>
            </Pressable>

            <Link href="/(auth)/registro" replace asChild>
              <Pressable className="min-h-[44px] items-center justify-center" accessibilityRole="link">
                <Text className="text-label-lg text-on-surface-variant">¿Correo equivocado? Regístrate de nuevo</Text>
              </Pressable>
            </Link>
            <Link href="/(auth)/login" replace asChild>
              <Pressable className="min-h-[44px] items-center justify-center" accessibilityRole="link">
                <Text className="text-label-lg text-primary" style={{ fontWeight: '600' }}>
                  Volver a iniciar sesión
                </Text>
              </Pressable>
            </Link>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
