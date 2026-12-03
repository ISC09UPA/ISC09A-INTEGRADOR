/// <reference types="node" />
import { describe, expect, it, jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

const mockSolicitarApi = jest.fn<(ruta: string) => Promise<unknown>>();
jest.mock('../services/backendApi', () => {
  class BackendApiError extends Error {
    status?: number;
    constructor(message: string, codigo?: number) {
      super(message);
      this.status = codigo;
    }
  }
  return { backendApiEnabled: true, solicitarApi: (ruta: string) => mockSolicitarApi(ruta), BackendApiError };
});

// eslint-disable-next-line import/first
import { optimoHumedad } from '../src/components/inicio/DiagnosticoCard';
// eslint-disable-next-line import/first
import { BackendApiError } from '../services/backendApi';
// eslint-disable-next-line import/first
import { aEscaneo, ultimoDiagnostico, type DiagnosticoApi } from '../services/escaneosService';
// eslint-disable-next-line import/first
import { mapearRiegoApi } from '../services/telemetriaMapping';
// eslint-disable-next-line import/first
import { mapearAlertaTimeline } from '../services/timelineService';
// eslint-disable-next-line import/first
import { urlImagenSegura } from '../utils/formato';

const DIAG: DiagnosticoApi = {
  id: 7,
  fechaHora: '2026-12-03T10:00:00Z',
  especie: 'Lavanda',
  probabilidadEspecie: 0.913,
  estado: 'sana',
  nivel: 'ok',
  recomendacion: 'Planta sana.',
  humedadSuelo: 31.6,
  origen: 'camara',
};

describe('diagnósticos reales', () => {
  it('se mapean con la ficha del catálogo de su especie', () => {
    const e = aEscaneo(DIAG);
    expect(e.especie).toBe('Lavanda');
    expect(e.nombreCientifico).toBe('Lavandula angustifolia Mill.');
    expect(e.condicionesOptimas?.humedadSustrato).toBe('20% - 40%');
    expect(e.confianzaPct).toBe(91.3);
    expect(e.salud).toBe('vigorosa_sana');
    expect(e.origen).toBe('raspberry');
    expect(e.descripcionSalud).toBe('sana · Planta sana. · Humedad de suelo 32%');
    expect(e.imagenUrl).toBeUndefined(); // nunca una imagen de ejemplo
  });

  it('una especie fuera del catálogo no inventa ficha', () => {
    const e = aEscaneo({ ...DIAG, especie: 'Planta rara', origen: 'app' });
    expect(e.condicionesOptimas).toBeUndefined();
    expect(e.nombreCientifico).toBe('');
    expect(e.origen).toBe('app');
  });

  it('sin diagnósticos (404) Inicio muestra "todavía no hay", no un error', async () => {
    mockSolicitarApi.mockRejectedValueOnce(new BackendApiError('No encontrado', 404));
    await expect(ultimoDiagnostico()).resolves.toBeNull();
  });

  it('el último diagnóstico viene de /api/Diagnosticos/ultimo', async () => {
    mockSolicitarApi.mockResolvedValueOnce(DIAG);
    expect((await ultimoDiagnostico())?.especie).toBe('Lavanda');
    expect(mockSolicitarApi).toHaveBeenLastCalledWith(expect.stringContaining('/api/Diagnosticos/ultimo'));
  });

  it('el "Óptimo" de humedad sale de la ficha de la especie real', () => {
    expect(optimoHumedad(aEscaneo(DIAG))).toBe('Óptimo para Lavanda: 20% - 40%');
    expect(optimoHumedad(null)).toBeUndefined();
    expect(optimoHumedad(aEscaneo({ ...DIAG, especie: null }))).toBeUndefined();
  });
});

describe('timeline real', () => {
  it('las alertas se muestran; "riego realizado" no se repite (ya sale como riego)', () => {
    const alerta = { id: 1, tipo: 'deposito_vacio', nivel: 'critica', titulo: 'Sin agua', mensaje: 'm', fechaHora: 'f' };
    expect(mapearAlertaTimeline(alerta)?.tipo).toBe('alerta');
    expect(mapearAlertaTimeline({ ...alerta, tipo: 'riego_realizado' })).toBeNull();
  });

  it('el riego usa la zona que mandó la Raspberry, no una planta de ejemplo', () => {
    const r = mapearRiegoApi({
      id: 1, invernaderoId: 1, zona: 'principal', fechaHoraInicio: 'f', duracionSegundos: 8,
      volumenMl: null, origen: 'manual', humedadDetectada: null, umbral: null,
    });
    expect(r.plantaId).toBe('principal');
  });
});

describe('sin datos de ejemplo en la app', () => {
  const raiz = path.join(__dirname, '..');
  const archivos = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const ruta = path.join(dir, e.name);
      if (e.isDirectory()) return archivos(ruta);
      return /\.(ts|tsx)$/.test(e.name) ? [ruta] : [];
    });
  const codigo = [...archivos(path.join(raiz, 'src')), ...archivos(path.join(raiz, 'services'))];

  it('no se cargan imágenes de ejemplo de internet', () => {
    expect(urlImagenSegura('https://lh3.googleusercontent.com/aida-public/x')).toBeUndefined();
    const conImagenes = codigo.filter((f) => fs.readFileSync(f, 'utf8').includes('googleusercontent'));
    expect(conImagenes).toEqual([]);
  });

  it('el simulador, las plantas y los escaneos semilla ya no existen', () => {
    for (const f of ['src/mocks/simulador.ts', 'services/plantasService.ts', 'src/components/inicio/CarruselCultivos.tsx'])
      expect(fs.existsSync(path.join(raiz, f))).toBe(false);
    const datos = fs.readFileSync(path.join(raiz, 'src/mocks/datos.ts'), 'utf8');
    expect(datos).not.toMatch(/PLANTAS_SEMILLA|ESCANEOS_SEMILLA|EVENTOS_SEMILLA|USUARIOS_SEMILLA/);
  });

  it('solo la pantalla Reglas (Modo demostración) usa datos locales de ejemplo', () => {
    const usanMocks = codigo
      .filter((f) => /@\/mocks|\/mocks\//.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(raiz, f))
      .sort();
    expect(usanMocks).toEqual(['services/bd.ts']);
    expect(fs.readFileSync(path.join(raiz, 'src/app/(tabs)/reglas.tsx'), 'utf8')).toContain('Modo demostración');
  });
});
