import { useTema } from '@/hooks/useTema';
import { IMG_VISTA_VIVA, PLANTAS_SEMILLA } from '@/mocks/datos';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { backendApiEnabled } from '../../services/backendApi';
import { ultimaFoto } from '../../services/camaraService';
import { relativo, urlImagenSegura } from '../../utils/formato';

/** La Raspberry toma una foto cada INTERVALO_FOTO_S (1 h); revisar cada 5 min basta. */
const INTERVALO_FOTO_MS = 5 * 60_000;

const IMAGENES_DEMO = [IMG_VISTA_VIVA, PLANTAS_SEMILLA[0].imagenUrl, PLANTAS_SEMILLA[1].imagenUrl];

/** Última foto real de la cámara de la Raspberry (con API) o imágenes de demostración (sin API). */
export function LiveFeed({ online }: { online: boolean }) {
  return backendApiEnabled ? <FotoReal online={online} /> : <FotoDemo online={online} />;
}

function Marco({ children }: { children: React.ReactNode }) {
  const tema = useTema();
  return (
    <View
      className="relative h-64 w-full overflow-hidden rounded-2xl"
      style={{ backgroundColor: tema.surfaceContainerHighest }}
    >
      {children}
    </View>
  );
}

function Etiqueta({ texto, punto }: { texto: string; punto: string }) {
  return (
    <View className="absolute left-3 top-3 flex-row items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1">
      <View className={`h-1.5 w-1.5 rounded-full ${punto}`} />
      <Text className="text-label-sm text-white">{texto}</Text>
    </View>
  );
}

function Mensaje({ titulo, detalle }: { titulo: string; detalle: string }) {
  const tema = useTema();
  return (
    <View className="flex-1 items-center justify-center gap-1 p-4">
      <Text style={{ fontSize: 16, fontWeight: '600', color: tema.onSurface, textAlign: 'center' }}>{titulo}</Text>
      <Text style={{ fontSize: 14, color: tema.onSurfaceVariant, textAlign: 'center' }}>{detalle}</Text>
    </View>
  );
}

function FotoReal({ online }: { online: boolean }) {
  const foto = useQuery({
    queryKey: ['fotoCamara'],
    queryFn: ultimaFoto,
    refetchInterval: INTERVALO_FOTO_MS,
    staleTime: INTERVALO_FOTO_MS,
  });

  if (foto.isLoading) {
    return (
      <Marco>
        <Mensaje titulo="Cargando la foto de la cámara…" detalle="" />
      </Marco>
    );
  }
  if (foto.isError) {
    return (
      <Marco>
        <Mensaje titulo="No se pudo cargar la foto" detalle={foto.error.message} />
      </Marco>
    );
  }
  if (!foto.data) {
    return (
      <Marco>
        <Mensaje
          titulo="La cámara todavía no ha mandado fotos"
          detalle="La Raspberry sube una foto cada hora cuando tiene configurada la API."
        />
      </Marco>
    );
  }

  return (
    <Marco>
      <Image
        source={foto.data.fuente}
        style={{ width: '100%', height: '100%' }}
        contentFit="cover"
        accessibilityLabel="Última foto de la cámara del invernadero"
      />
      <Etiqueta
        texto={`Cámara · ${relativo(foto.data.fechaHora)}${online ? '' : ' · sin conexión'}`}
        punto={online ? 'bg-green-500' : 'bg-gray-400'}
      />
    </Marco>
  );
}

function FotoDemo({ online }: { online: boolean }) {
  const tema = useTema();
  const [marco, setMarco] = useState(0);
  const imagen = urlImagenSegura(IMAGENES_DEMO[marco]);

  useEffect(() => {
    if (!online) return;
    const t = setInterval(() => setMarco((m) => (m + 1) % IMAGENES_DEMO.length), 1500);
    return () => clearInterval(t);
  }, [online]);

  if (!online) {
    return (
      <Marco>
        <Mensaje titulo="Sin señal de la cámara" detalle="La Raspberry Pi está offline." />
      </Marco>
    );
  }

  return (
    <Marco>
      {imagen && <Image source={{ uri: imagen }} style={{ width: '100%', height: '100%' }} contentFit="cover" />}
      <Etiqueta texto="Demostración (sin API)" punto="bg-red-500" />
      <View
        pointerEvents="none"
        className="absolute inset-6 rounded-2xl border-2"
        style={{ borderColor: `${tema.primaryFixed}B3` }}
      />
    </Marco>
  );
}
