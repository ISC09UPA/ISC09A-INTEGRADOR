import { Platform } from 'react-native';

import type { EscaneoPlanta, EstadoSaludEscaneo } from '../types';
import { backendApiEnabled, solicitarApi } from './backendApi';
import { espera, escribir, leer } from './bd';
import { nuevoIdEscaneo } from './ids';
import { IMG_VISTA_VIVA, PLANTAS_SEMILLA } from '@/mocks/datos';

// Identificación de plantas con foto. Con la API configurada usa Custom Vision
// (POST /api/Diagnosticos: especie + estado + humedad de suelo real); sin API, el catálogo de ejemplo.

const INVERNADERO_ID = process.env.EXPO_PUBLIC_INVERNADERO_ID ?? '1';

/** Respuesta de POST /api/Diagnosticos. */
interface DiagnosticoApi {
  id: number;
  fechaHora: string;
  especie?: string | null;
  probabilidadEspecie?: number | null;
  estado?: string | null;
  probabilidadEstado?: number | null;
  humedadSuelo?: number | null;
  nivel: 'ok' | 'atencion' | 'critico' | 'sin_datos';
  recomendacion: string;
}

const SALUD_POR_NIVEL: Record<DiagnosticoApi['nivel'], EstadoSaludEscaneo> = {
  ok: 'vigorosa_sana',
  atencion: 'observar',
  critico: 'plaga_detectada',
  sin_datos: 'observar',
};

const CATALOGO_MOCK: Omit<EscaneoPlanta, 'id' | 'fecha' | 'imagenUrl'>[] = [
  {
    especie: 'Albahaca Genovesa',
    nombreCientifico: 'Ocimum basilicum L.',
    confianzaPct: 98,
    salud: 'vigorosa_sana',
    descripcionSalud: 'Sin patógenos detectados · Clorofila excelente (94%)',
    sectorAsignado: undefined,
    condicionesOptimas: {
      humedadSustrato: '45% - 60%',
      temperatura: '20°C - 26°C',
      fotoperiodo: '6 - 8h Luz directa',
      riegoSugerido: '180 mL cada 14 h',
    },
    perfilAgronomico:
      'Herbácea aromática anual de follaje tierno y alta demanda osmótica. Muy sensible a bajas temperaturas y compactación radicular. Recomendado microgoteo focalizado en base para evitar moho foliar.',
    ubicacionCompra: 'Vivero La Cosecha · $45',
  },
  {
    especie: 'Tomate Cherry',
    nombreCientifico: 'Solanum lycopersicum',
    confianzaPct: 99.1,
    salud: 'vigorosa_sana',
    descripcionSalud: 'Vigorosa y sana · Sin patógenos detectados',
    sectorAsignado: undefined,
    condicionesOptimas: {
      humedadSustrato: '50% - 70%',
      temperatura: '21°C - 27°C',
      fotoperiodo: '6 - 8h Luz directa',
      riegoSugerido: '220 mL cada 12 h',
    },
    perfilAgronomico:
      'Cultivar precoz de fructificación en racimo. Requiere tutorado y riego localizado constante para evitar agrietamiento del fruto y apicalnecrosis.',
    ubicacionCompra: 'Vivero Hortícola Central · $38',
  },
  {
    especie: 'Menta Piperita',
    nombreCientifico: 'Mentha × piperita',
    confianzaPct: 96.5,
    salud: 'observar',
    descripcionSalud: 'Ligera pérdida de turgencia · Revisar riego en 2 días',
    sectorAsignado: undefined,
    condicionesOptimas: {
      humedadSustrato: '55% - 75%',
      temperatura: '18°C - 24°C',
      fotoperiodo: '4 - 6h Media sombra',
      riegoSugerido: '200 mL cada 16 h',
    },
    perfilAgronomico:
      'Perenne de alta demanda hídrica y crecimiento agresivo. Cultivar en contenedor; buena ventilación para evitar mildiu.',
    ubicacionCompra: 'Mesa Grow & Bonsái · $60',
  },
];

/** Arma el multipart con la foto (en web la URI es un blob; en el teléfono, un archivo local). */
async function formularioFoto(uri: string): Promise<FormData> {
  const datos = new FormData();
  datos.append('invernaderoId', INVERNADERO_ID);
  datos.append('origen', 'app');
  if (Platform.OS === 'web') {
    const archivo = await (await fetch(uri)).blob();
    datos.append('foto', archivo, 'planta.jpg');
  } else {
    const tipo = uri.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    // React Native acepta { uri, name, type } como archivo en FormData
    datos.append('foto', { uri, name: tipo === 'image/png' ? 'planta.png' : 'planta.jpg', type: tipo } as unknown as Blob);
  }
  return datos;
}

/** Diagnóstico real con Custom Vision a través de la API. */
async function diagnosticarConApi(uri: string): Promise<EscaneoPlanta> {
  const d = await solicitarApi<DiagnosticoApi>('/api/Diagnosticos', {
    method: 'POST',
    body: await formularioFoto(uri),
  });
  const conocida = CATALOGO_MOCK.find(
    (c) => d.especie && c.especie.toLowerCase().includes(d.especie.toLowerCase()),
  );
  const humedad = d.humedadSuelo != null ? ` · Humedad de suelo ${d.humedadSuelo.toFixed(0)}%` : '';
  const escaneo: EscaneoPlanta = {
    id: `diag-${d.id}`,
    fecha: d.fechaHora,
    especie: d.especie ?? 'Especie no identificada',
    nombreCientifico: conocida?.nombreCientifico ?? '',
    confianzaPct: Math.round((d.probabilidadEspecie ?? d.probabilidadEstado ?? 0) * 1000) / 10,
    salud: SALUD_POR_NIVEL[d.nivel] ?? 'observar',
    descripcionSalud: `${d.estado ? `${d.estado} · ` : ''}${d.recomendacion}${humedad}`,
    imagenUrl: uri,
    condicionesOptimas: conocida?.condicionesOptimas ?? {
      humedadSustrato: '—',
      temperatura: '—',
      fotoperiodo: '—',
      riegoSugerido: '—',
    },
    perfilAgronomico: conocida?.perfilAgronomico ?? 'Diagnóstico generado con Azure Custom Vision.',
  };
  await escribir((bd) => {
    bd.escaneos.unshift(escaneo);
  });
  return escaneo;
}

/** Análisis "IA": con API usa Custom Vision; sin API, latencia + selección del catálogo de ejemplo. */
export async function identificarPlanta(urImagenLocal: string | null): Promise<EscaneoPlanta> {
  if (backendApiEnabled && urImagenLocal) return diagnosticarConApi(urImagenLocal);
  await espera(1400); // análisis simulado
  const indice = Math.floor(Math.random() * CATALOGO_MOCK.length);
  const base = CATALOGO_MOCK[indice];
  const escaneo: EscaneoPlanta = {
    ...base,
    id: nuevoIdEscaneo(),
    fecha: new Date().toISOString(),
    imagenUrl: urImagenLocal ?? PLANTAS_SEMILLA[indice]?.imagenUrl ?? IMG_VISTA_VIVA,
    confianzaPct: Math.min(99.8, base.confianzaPct + Math.random() * 1.5 - 0.7),
  };
  await escribir((bd) => {
    bd.escaneos.unshift(escaneo);
  });
  return escaneo;
}

export async function listarEscaneos(): Promise<EscaneoPlanta[]> {
  await espera(250);
  const bd = await leer();
  return [...bd.escaneos].sort((a, b) => b.fecha.localeCompare(a.fecha));
}

export async function asignarSector(escaneoId: string, sector: string): Promise<void> {
  await espera(200);
  await escribir((bd) => {
    const escaneo = bd.escaneos.find((s) => s.id === escaneoId);
    if (escaneo) escaneo.sectorAsignado = sector;
  });
}
