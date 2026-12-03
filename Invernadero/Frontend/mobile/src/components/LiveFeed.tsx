import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { Text, View } from 'react-native';

/**
 * Lugar de la cámara de la Raspberry. No hay video en vivo: la Raspberry toma fotos cada cierto tiempo y se
 * analizan en la nube (la última revisión automática aparece en Inicio). Aquí nunca se muestran fotos de ejemplo.
 */
export function LiveFeed({ online }: { online: boolean }) {
  const tema = useTema();

  return (
    <View
      className="h-40 w-full items-center justify-center gap-1 rounded-2xl p-4"
      style={{ backgroundColor: tema.surfaceContainerHighest }}
      accessibilityLabel="Cámara de la Raspberry"
    >
      <MaterialIcons name={online ? 'photo-camera' : 'videocam-off'} size={32} color={tema.onSurfaceVariant} />
      <Text style={{ fontSize: 16, fontWeight: '600', color: tema.onSurface, textAlign: 'center' }}>
        {online ? 'Sin video en vivo' : 'Raspberry sin conexión'}
      </Text>
      <Text style={{ fontSize: 13, color: tema.onSurfaceVariant, textAlign: 'center' }}>
        {online
          ? 'La cámara de la Raspberry toma fotos cada cierto tiempo; la última revisión está en Inicio.'
          : 'Los controles se activan cuando la Raspberry vuelva a conectarse.'}
      </Text>
    </View>
  );
}
