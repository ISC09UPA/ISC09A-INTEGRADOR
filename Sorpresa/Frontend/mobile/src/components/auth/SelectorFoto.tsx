import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import Vidrio from '@/components/ui/Vidrio';
import Boton from '@/components/ui/Boton';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel, radius } from '@/constants/tokens';
import type { FotoAdjunto, TipoImagen } from '@/types';

interface Props {
  titulo: string;
  descripcion?: string;
  obligatoria?: boolean;
  foto: FotoAdjunto | null;
  onCambiar: (foto: FotoAdjunto | null) => void;
  camaraFrontal?: boolean;
}

type Origen = 'camara' | 'galeria';

const MAXIMO_BYTES = 5 * 1024 * 1024;

function tipoDeImagen(asset: ImagePicker.ImagePickerAsset): TipoImagen | null {
  const mime = asset.mimeType?.toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/png') return mime;

  const nombre = (asset.fileName ?? '').toLowerCase();
  if (nombre.endsWith('.png')) return 'image/png';
  if (nombre.endsWith('.jpg') || nombre.endsWith('.jpeg')) return 'image/jpeg';
  return null;
}

function convertir(asset: ImagePicker.ImagePickerAsset): FotoAdjunto {
  const type = tipoDeImagen(asset);
  if (!type) throw new Error('Selecciona una imagen JPG o PNG.');
  if (asset.fileSize && asset.fileSize > MAXIMO_BYTES) {
    throw new Error('La fotografía debe pesar máximo 5 MB.');
  }

  const extension = type === 'image/png' ? 'png' : 'jpg';
  const nombre = asset.fileName && /\.(jpe?g|png)$/i.test(asset.fileName)
    ? asset.fileName
    : `foto.${extension}`;

  return { uri: asset.uri, name: nombre, type, file: asset.file };
}

export default function SelectorFoto({
  titulo,
  descripcion,
  obligatoria = false,
  foto,
  onCambiar,
  camaraFrontal = false,
}: Props) {
  const d = useDiseno();
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState('');

  const seleccionar = async (origen: Origen) => {
    setError('');
    setProcesando(true);
    try {
      const permiso = origen === 'camara'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (Platform.OS !== 'web' && !permiso.granted) {
        setError(origen === 'camara'
          ? 'Necesitas permitir el acceso a la cámara.'
          : 'Necesitas permitir el acceso a tus fotos.');
        return;
      }

      const opciones = {
        allowsEditing: true,
        aspect: [1, 1] as [number, number],
        quality: 0.8,
        mediaTypes: 'images' as const,
        ...(origen === 'camara' && camaraFrontal
          ? { cameraType: ImagePicker.CameraType.front }
          : {}),
      };

      const resultado = origen === 'camara'
        ? await ImagePicker.launchCameraAsync(opciones)
        : await ImagePicker.launchImageLibraryAsync(opciones);

      if (resultado.canceled) return;
      onCambiar(convertir(resultado.assets[0]));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo seleccionar la fotografía.');
    } finally {
      setProcesando(false);
    }
  };

  return (
    <View style={[s.contenedor, { gap: d.bajo ? 8 : 12 }]}>
      <Text style={[s.titulo, { fontSize: d.estrecho ? 12 : 13 }]}>
        {titulo}{obligatoria ? ' *' : ' (opcional)'}
      </Text>
      {!!descripcion && (
        <Text style={[s.descripcion, { fontSize: d.estrecho ? 11 : 12 }]}>{descripcion}</Text>
      )}

      <Vidrio
        tinte={foto ? pastel.menta : colors.superficie}
        style={[s.vista, { padding: d.estrecho ? 10 : 12 }]}
      >
        {foto ? (
          <>
            <Image source={{ uri: foto.uri }} style={s.miniatura} />
            <View style={s.detalle}>
              <Text style={s.nombreFoto} numberOfLines={1}>{foto.name}</Text>
              <Text style={s.accionTexto}>Foto lista para enviar</Text>
            </View>
            <Pressable
              onPress={() => { setError(''); onCambiar(null); }}
              disabled={procesando}
              accessibilityRole="button"
              accessibilityLabel="Quitar fotografía"
              hitSlop={8}
            >
              <Feather name="x" size={18} color={colors.alerta} />
            </Pressable>
          </>
        ) : (
          <>
            <Feather name="camera" size={20} color={colors.verdeOscuro} />
            <Text style={s.sinFoto}>
              {obligatoria ? 'Selecciona una foto para continuar' : 'Ninguna foto seleccionada'}
            </Text>
          </>
        )}
        {procesando && (
          <View style={s.cargando}>
            <ActivityIndicator color={colors.verdeOscuro} />
          </View>
        )}
      </Vidrio>

      <View style={s.acciones}>
        <Boton
          titulo="Tomar foto"
          variante="claro"
          icono="camera"
          onPress={() => seleccionar('camara')}
          disabled={procesando}
        />
        <Boton
          titulo="Desde galería"
          variante="borde"
          icono="image"
          onPress={() => seleccionar('galeria')}
          disabled={procesando}
        />
      </View>

      {!!error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  contenedor: { width: '100%' },
  titulo: { fontFamily: font.medium, color: colors.texto },
  descripcion: { fontFamily: font.regular, color: colors.textoSuave },
  vista: {
    minHeight: 74,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.md,
  },
  miniatura: { width: 54, height: 54, borderRadius: radius.sm, backgroundColor: colors.superficie },
  detalle: { flex: 1, gap: 2 },
  nombreFoto: { fontFamily: font.medium, color: colors.texto },
  accionTexto: { fontFamily: font.regular, fontSize: 12, color: colors.verdeOscuro },
  sinFoto: { flex: 1, fontFamily: font.regular, fontSize: 13, color: colors.textoSuave },
  cargando: { position: 'absolute', right: 10, bottom: 6 },
  acciones: { flexDirection: 'row', gap: 10 },
  error: { fontFamily: font.regular, fontSize: 12, color: colors.alerta },
});
