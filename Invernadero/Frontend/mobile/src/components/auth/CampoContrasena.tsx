import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

interface Props {
  etiqueta: string;
  valor: string;
  onCambiar: (texto: string) => void;
  error?: string;
  /** "password" para la actual, "new-password" para la nueva (el teclado sugiere una segura). */
  autoComplete?: 'password' | 'new-password';
}

/** Campo de contraseña con botón para mostrarla u ocultarla. */
export function CampoContrasena({ etiqueta, valor, onCambiar, error, autoComplete = 'password' }: Props) {
  const tema = useTema();
  const [visible, setVisible] = useState(false);

  return (
    <View>
      <Text className="mb-1 text-label-lg text-on-surface-variant">{etiqueta}</Text>
      <View
        className={`flex-row items-center rounded-xl bg-surface-container-lowest min-h-[48px] ${error ? 'border border-error' : ''}`}
      >
        <TextInput
          value={valor}
          onChangeText={onCambiar}
          placeholder="••••••••"
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoComplete={autoComplete}
          accessibilityLabel={etiqueta}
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
