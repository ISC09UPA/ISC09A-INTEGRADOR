import * as Location from 'expo-location';
import type { Vivero } from '../types';
import { backendApiEnabled, solicitarApi } from './backendApi';

// Viveros reales cercanos: ubicación del teléfono + Azure Maps a través de la API
// (GET /api/Viveros). La llave de Azure Maps vive en el servidor, nunca en la app.

export interface PuntoMapa {
  latitud: number;
  longitud: number;
}

/** Centro de Aguascalientes: se usa si el usuario no da permiso de ubicación. */
export const UBICACION_PREDETERMINADA: PuntoMapa = { latitud: 21.8818, longitud: -102.2916 };

export const RADIO_KM = 10;

export interface ViverosCercanos {
  usuario: PuntoMapa;
  /** false si se usó la ubicación predeterminada (permiso negado o sin GPS). */
  ubicacionReal: boolean;
  especie: string | null;
  viveros: Vivero[];
}

interface RespuestaViveros {
  especie: string | null;
  latitud: number;
  longitud: number;
  radioKm: number;
  viveros: Vivero[];
}

/** Ubicación actual (pide permiso). Si se niega o falla, Aguascalientes centro. */
export async function obtenerUbicacion(): Promise<{ punto: PuntoMapa; real: boolean }> {
  try {
    const permiso = await Location.requestForegroundPermissionsAsync();
    if (!permiso.granted) return { punto: UBICACION_PREDETERMINADA, real: false };
    const ultima = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
    const posicion =
      ultima ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return {
      punto: { latitud: posicion.coords.latitude, longitud: posicion.coords.longitude },
      real: true,
    };
  } catch {
    return { punto: UBICACION_PREDETERMINADA, real: false };
  }
}

export async function listarViverosCercanos(especie?: string | null): Promise<ViverosCercanos> {
  if (!backendApiEnabled) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para buscar viveros.');
  }
  const { punto, real } = await obtenerUbicacion();
  const consulta = new URLSearchParams({
    lat: String(punto.latitud),
    lon: String(punto.longitud),
    radioKm: String(RADIO_KM),
  });
  if (especie) consulta.set('especie', especie);
  const respuesta = await solicitarApi<RespuestaViveros>(`/api/Viveros?${consulta.toString()}`);
  return { usuario: punto, ubicacionReal: real, especie: respuesta.especie, viveros: respuesta.viveros };
}

/** Token corto (10 min) que solo sirve para las teselas del mapa: es lo único que entra al WebView. */
export async function obtenerTokenTeselas(): Promise<{ token: string; expiraEn: string }> {
  return solicitarApi<{ token: string; expiraEn: string }>('/api/Viveros/teselas/token');
}

/** URL de Google Maps con la ruta hasta el vivero (no requiere llave). */
export function urlComoLlegar(vivero: Vivero): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${vivero.latitud},${vivero.longitud}`;
}
