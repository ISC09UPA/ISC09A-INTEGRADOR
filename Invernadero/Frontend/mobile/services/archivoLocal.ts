import { File } from 'expo-file-system';

/**
 * Archivo local listo para adjuntar a un FormData.
 *
 * En Expo SDK 58 el fetch global en Android/iOS es expo/fetch, que ya no acepta el objeto
 * { uri, name, type } de React Native ("Unsupported FormDataPart implementation"). El File de
 * expo-file-system implementa Blob: expo/fetch lee sus bytes y toma el nombre (con extensión)
 * y el tipo MIME (según la extensión) para el encabezado de la parte multipart.
 */
export function archivoParaSubir(uri: string, mensajeSiFalta: string): File {
  const archivo = new File(uri);
  if (!archivo.exists || archivo.size === 0) {
    throw new Error(mensajeSiFalta);
  }
  return archivo;
}
