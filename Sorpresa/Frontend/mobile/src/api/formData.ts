import { Platform } from 'react-native';
import type { FotoAdjunto } from '@/types';

/**
 * Adjunta una foto al FormData con el formato que espera cada plataforma.
 * En nativo React Native acepta `{ uri, name, type }`; en web necesita un File/Blob.
 */
export async function adjuntarFoto(
  formulario: FormData,
  campo: string,
  foto: FotoAdjunto,
): Promise<void> {
  if (typeof File !== 'undefined' && foto.file instanceof File) {
    const archivo = new File([foto.file], foto.name, { type: foto.type });
    formulario.append(campo, archivo, foto.name);
    return;
  }

  if (Platform.OS === 'web') {
    const respuesta = await fetch(foto.uri);
    const blob = await respuesta.blob();
    formulario.append(campo, new Blob([blob], { type: foto.type }), foto.name);
    return;
  }

  formulario.append(campo, { uri: foto.uri, name: foto.name, type: foto.type } as unknown as Blob);
}
