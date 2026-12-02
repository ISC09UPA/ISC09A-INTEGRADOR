import { BackendApiError, backendApiEnabled, encabezadosSesion, solicitarApi, urlBaseApi } from './backendApi';

const INVERNADERO_ID = Number.parseInt(process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1', 10);

/** Foto que subió la cámara de la Raspberry (GET /api/Fotos/ultima). */
interface FotoApi {
  id: number;
  invernaderoId: number | null;
  fechaHora: string;
  bytes: number;
}

/** Lo que necesita expo-image para mostrar la foto (la imagen se pide con la sesión). */
export interface FotoCamara {
  id: number;
  fechaHora: string;
  fuente: { uri: string; headers: Record<string, string>; cacheKey: string };
}

/**
 * Última foto de la cámara de la Raspberry, o null si todavía no ha mandado ninguna.
 * La URL cambia con cada foto nueva (lleva el Id), así que se puede guardar en caché.
 */
export async function ultimaFoto(): Promise<FotoCamara | null> {
  if (!backendApiEnabled || !urlBaseApi) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para ver la cámara.');
  }
  let foto: FotoApi;
  try {
    foto = await solicitarApi<FotoApi>(`/api/Fotos/ultima?invernaderoId=${INVERNADERO_ID}`);
  } catch (error) {
    if (error instanceof BackendApiError && error.status === 404) return null;
    throw error;
  }
  return {
    id: foto.id,
    fechaHora: foto.fechaHora,
    fuente: {
      uri: `${urlBaseApi}/api/Fotos/${foto.id}/imagen`,
      headers: encabezadosSesion(),
      cacheKey: `foto-camara-${foto.id}`,
    },
  };
}
