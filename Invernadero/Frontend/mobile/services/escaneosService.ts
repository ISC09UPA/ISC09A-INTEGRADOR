import { Platform } from 'react-native';
import type { EscaneoPlanta, EstadoSaludEscaneo } from '../types';
import { archivoParaSubir } from './archivoLocal';
import { BackendApiError, backendApiEnabled, solicitarApi, urlBaseApi } from './backendApi';
import { buscarFichaEspecie } from './catalogoEspecies';

// Identificación de plantas con foto y su historial: todo sale de la API (Custom Vision + Azure SQL).
// POST /api/Diagnosticos analiza la foto; GET /api/Diagnosticos es el historial (de la app y de la Raspberry).

const INVERNADERO_ID = process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1';
/** En Cámara se ven los 5 más recientes; "Ver todo" pide hasta el máximo de la API. */
export const LIMITE_HISTORIAL = 5;
export const LIMITE_HISTORIAL_COMPLETO = 200;

/** Respuesta de /api/Diagnosticos. */
export interface DiagnosticoApi {
  id: number;
  fechaHora: string;
  especie?: string | null;
  probabilidadEspecie?: number | null;
  estado?: string | null;
  probabilidadEstado?: number | null;
  humedadSuelo?: number | null;
  nivel: 'ok' | 'atencion' | 'critico' | 'sin_datos' | string;
  recomendacion: string;
  /** "app" (foto del teléfono) o "camara" (cámara de la Raspberry). */
  origen: string;
  /** Hay foto guardada (Blob) y se pide con GET /api/Diagnosticos/{id}/imagen. */
  tieneFoto?: boolean;
}

/**
 * La foto de un diagnóstico se pide con la sesión (nunca hay URL pública); su Id no cambia, así que va en caché.
 * El token no va aquí (estos datos se guardan en el teléfono): se agrega con conSesion al mostrarla.
 */
export function fuenteFotoDiagnostico(id: number): NonNullable<EscaneoPlanta['fotoApi']> {
  return {
    uri: `${urlBaseApi}/api/Diagnosticos/${id}/imagen`,
    cacheKey: `foto-diagnostico-${id}`,
  };
}

const SALUD_POR_NIVEL: Record<string, EstadoSaludEscaneo> = {
  ok: 'vigorosa_sana',
  atencion: 'observar',
  critico: 'plaga_detectada',
  sin_datos: 'observar',
};

function exigirApi(): void {
  if (!backendApiEnabled) throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para identificar plantas.');
}

/** Diagnóstico de la API → escaneo para la pantalla, con la ficha del catálogo de 28 especies. */
export function aEscaneo(d: DiagnosticoApi, imagenUrl?: string): EscaneoPlanta {
  const ficha = buscarFichaEspecie(d.especie);
  const humedad = d.humedadSuelo != null ? ` · Humedad de suelo ${d.humedadSuelo.toFixed(0)}%` : '';
  return {
    id: `diag-${d.id}`,
    fecha: d.fechaHora,
    especie: d.especie ?? 'Especie no identificada',
    nombreCientifico: ficha?.nombreCientifico ?? '',
    confianzaPct: Math.round((d.probabilidadEspecie ?? d.probabilidadEstado ?? 0) * 1000) / 10,
    salud: SALUD_POR_NIVEL[d.nivel] ?? 'observar',
    descripcionSalud: `${d.estado ? `${d.estado} · ` : ''}${d.recomendacion}${humedad}`,
    imagenUrl,
    fotoApi: d.tieneFoto && urlBaseApi ? fuenteFotoDiagnostico(d.id) : undefined,
    origen: d.origen === 'app' ? 'app' : 'raspberry',
    condicionesOptimas: ficha?.condicionesOptimas,
    perfilAgronomico: ficha?.perfilAgronomico ?? '',
  };
}

/** Arma el multipart con la foto (en web la URI es un blob; en el teléfono, un archivo local). */
async function formularioFoto(uri: string): Promise<FormData> {
  const datos = new FormData();
  datos.append('invernaderoId', INVERNADERO_ID);
  datos.append('origen', 'app');
  if (Platform.OS === 'web') {
    const archivo = await (await fetch(uri)).blob();
    datos.append('foto', archivo, 'planta.jpg');
  } else {
    // image-picker (quality < 1) deja la foto como .jpg en caché: name y type (image/jpeg) salen del File
    datos.append('foto', archivoParaSubir(uri, 'La foto ya no está disponible. Vuelve a tomarla.'));
  }
  return datos;
}

/**
 * Diagnóstico real con Custom Vision a través de la API (queda guardado en el historial de la API).
 * llave: Idempotency-Key de la cola sin conexión (la misma foto no se analiza dos veces).
 */
export async function identificarPlanta(uriImagenLocal: string, llave?: string): Promise<EscaneoPlanta> {
  exigirApi();
  const d = await solicitarApi<DiagnosticoApi>('/api/Diagnosticos', {
    method: 'POST',
    body: await formularioFoto(uriImagenLocal),
    headers: llave ? { 'Idempotency-Key': llave } : undefined,
  });
  return aEscaneo(d, uriImagenLocal);
}

/** Historial de diagnósticos (más recientes primero), de la app y de la Raspberry. */
export async function listarEscaneos(limite: number = LIMITE_HISTORIAL): Promise<EscaneoPlanta[]> {
  exigirApi();
  const lista = await solicitarApi<DiagnosticoApi[]>(
    `/api/Diagnosticos?invernaderoId=${INVERNADERO_ID}&limite=${limite}`,
  );
  return lista.map((d) => aEscaneo(d));
}

/** Id numérico de la API a partir del id del escaneo ("diag-7" → 7); null si no viene de la API. */
export function idDiagnostico(e: Pick<EscaneoPlanta, 'id'>): number | null {
  const m = /^diag-(\d+)$/.exec(e.id);
  return m ? Number(m[1]) : null;
}

/** Un diagnóstico por su id (GET /api/Diagnosticos/{id}); null si no existe. */
export async function obtenerDiagnostico(id: number): Promise<EscaneoPlanta | null> {
  exigirApi();
  try {
    return aEscaneo(await solicitarApi<DiagnosticoApi>(`/api/Diagnosticos/${id}`));
  } catch (e) {
    if (e instanceof BackendApiError && e.status === 404) return null;
    throw e;
  }
}

/**
 * Último diagnóstico de la cámara del invernadero (null si todavía no hay ninguno). Las fotos del teléfono
 * (identificar una planta para buscar viveros) no cuentan: Inicio muestra la planta del invernadero.
 */
export async function ultimoDiagnosticoCamara(): Promise<EscaneoPlanta | null> {
  exigirApi();
  try {
    const d = await solicitarApi<DiagnosticoApi>(
      `/api/Diagnosticos/ultimo?invernaderoId=${INVERNADERO_ID}&origen=camara`,
    );
    if (d.origen !== 'app') return aEscaneo(d);
    // Una API anterior ignora origen: se busca en el historial reciente el último de la cámara
    const recientes = await solicitarApi<DiagnosticoApi[]>(
      `/api/Diagnosticos?invernaderoId=${INVERNADERO_ID}&limite=${LIMITE_HISTORIAL_COMPLETO}`,
    );
    const camara = recientes.find((r) => r.origen !== 'app');
    return camara ? aEscaneo(camara) : null;
  } catch (e) {
    if (e instanceof BackendApiError && e.status === 404) return null;
    throw e;
  }
}
