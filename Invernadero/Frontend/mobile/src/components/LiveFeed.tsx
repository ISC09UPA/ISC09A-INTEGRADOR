import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Text, View } from 'react-native';
import { backendApiEnabled, conSesion } from '../../services/backendApi';
import { ultimaFoto } from '../../services/camaraService';
import { relativo } from '../../utils/formato';

/** La Raspberry toma una foto cada INTERVALO_FOTO_S (2 h, de día) o con "Tomar foto"; revisar cada 5 min basta. */
const INTERVALO_FOTO_MS = 5 * 60_000;

/**
 * Cámara de la Raspberry. No hay video en vivo: se muestra la última foto que subió (POST /api/Fotos).
 * Si todavía no hay foto (o no hay API), un aviso. Aquí nunca se muestran fotos de ejemplo.
 */
export function LiveFeed({ online }: { online: boolean }) {
  return backendApiEnabled ? <FotoReal online={online} /> : <Aviso online={online} />;
}

function FotoReal({ online }: { online: boolean }) {
  const foto = useQuery({
    queryKey: ['fotoCamara'],
    queryFn: ultimaFoto,
    refetchInterval: INTERVALO_FOTO_MS,
    staleTime: INTERVALO_FOTO_MS,
  });

  if (foto.isLoading) return <Aviso online={online} titulo="Cargando la foto de la cámara…" detalle="" />;
  if (foto.isError) return <Aviso online={online} titulo="No se pudo cargar la foto" detalle={foto.error.message} />;
  if (!foto.data) {
    return (
      <Aviso
        online={online}
        titulo="La cámara todavía no ha mandado fotos"
        detalle="La Raspberry sube una foto cada 2 horas de día (8:00 a 20:00), o al tocar «Tomar foto»."
      />
    );
  }

  return (
    // 16:9 como la webcam (1280x720): la foto se ve completa y sin deformarse en vertical y horizontal
    <View className="relative w-full overflow-hidden rounded-2xl" style={{ aspectRatio: 16 / 9 }}>
      <Image
        source={conSesion(foto.data.fuente)}
        style={{ width: '100%', height: '100%' }}
        contentFit="cover"
        accessibilityLabel="Última foto de la cámara del invernadero"
      />
      <View className="absolute left-3 top-3 flex-row items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1">
        <View className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-green-500' : 'bg-gray-400'}`} />
        <Text className="text-label-sm text-white">
          {`Cámara · ${relativo(foto.data.fechaHora)}${online ? '' : ' · sin conexión'}`}
        </Text>
      </View>
    </View>
  );
}

/** Lugar de la cámara cuando no hay foto que mostrar. */
function Aviso({ online, titulo, detalle }: { online: boolean; titulo?: string; detalle?: string }) {
  const tema = useTema();

  return (
    <View
      className="h-40 w-full items-center justify-center gap-1 rounded-2xl p-4"
      style={{ backgroundColor: tema.surfaceContainerHighest }}
      accessibilityLabel="Cámara de la Raspberry"
    >
      <MaterialIcons name={online ? 'photo-camera' : 'videocam-off'} size={32} color={tema.onSurfaceVariant} />
      <Text style={{ fontSize: 16, fontWeight: '600', color: tema.onSurface, textAlign: 'center' }}>
        {titulo ?? (online ? 'Sin video en vivo' : 'Raspberry sin conexión')}
      </Text>
      <Text style={{ fontSize: 13, color: tema.onSurfaceVariant, textAlign: 'center' }}>
        {detalle ??
          (online
            ? 'La cámara de la Raspberry toma fotos cada cierto tiempo; la última revisión está en Inicio.'
            : 'Los controles se activan cuando la Raspberry vuelva a conectarse.')}
      </Text>
    </View>
  );
}
