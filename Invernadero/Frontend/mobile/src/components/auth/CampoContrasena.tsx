import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

interface Props {
  /** Texto arriba del campo; sin etiqueta (p. ej. en un modal) usa accessibilityLabel. */
  etiqueta?: string;
  valor: string;
  onCambiar: (texto: string) => void;
  error?: string;
  /** "password" para la actual, "new-password" para la nueva (el teclado sugiere una segura). */
  autoComplete?: 'password' | 'new-password';
  placeholder?: string;
  maxLength?: number;
  accessibilityLabel?: string;
  /** "relleno" (login, registro, perfil) o "borde" (modales de admin). */
  variante?: 'relleno' | 'borde';
  className?: string;
}

/** Campo de contraseña con el botón del ojito para mostrarla u ocultarla. */
export function CampoContrasena({
  etiqueta,
  valor,
  onCambiar,
  error,
  autoComplete = 'password',
  placeholder = '••••••••',
  maxLength,
  accessibilityLabel,
  variante = 'relleno',
  className = '',
}: Props) {
  const tema = useTema();
  const [visible, setVisible] = useState(false);
  const fondo = variante === 'borde' ? 'border border-outline-variant' : 'bg-surface-container-lowest';
  const nombre = accessibilityLabel ?? etiqueta ?? 'Contraseña';

  return (
    <View className={className}>
      {etiqueta && <Text className="mb-1 text-label-lg text-on-surface-variant">{etiqueta}</Text>}
      <View className={`flex-row items-center rounded-xl min-h-[48px] ${error ? 'border border-error' : fondo}`}>
        <TextInput
          value={valor}
          onChangeText={onCambiar}
          placeholder={placeholder}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={autoComplete}
          maxLength={maxLength}
          accessibilityLabel={nombre}
          className="flex-1 px-4 py-3 text-body-md text-on-surface"
          placeholderTextColor={tema.onSurfaceVariant}
        />
        <Pressable
          onPress={() => setVisible((v) => !v)}
          className="h-12 w-12 items-center justify-center"
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        >
          <MaterialIcons name={visible ? 'visibility-off' : 'visibility'} size={20} color={tema.onSurfaceVariant} />
        </Pressable>
      </View>
      {error && <Text className="text-label-md text-error">{error}</Text>}
    </View>
  );
}

/** Mismas reglas que la API: 8 a 128 caracteres y que la confirmación coincida. */
export function validarContrasenaNueva(nueva: string, confirmacion: string): string | undefined {
  if (nueva.length < 8) return 'Usa al menos 8 caracteres.';
  if (nueva.length > 128) return 'Usa máximo 128 caracteres.';
  if (nueva !== confirmacion) return 'Las contraseñas no coinciden.';
  return undefined;
}
