import { espera } from './bd';
import type { LecturaSensor, Riego, EstadoDispositivo } from '../types';
import { PLANTAS_SEMILLA, UMBRALES_SEMILLA } from '@/mocks/datos';
import { simulador } from '@/mocks/simulador';
import { backendApiEnabled, descargarCsvApi, solicitarApi } from './backendApi';
import {
  LecturaApi,
  LecturasActualesApi,
  mapearLecturasActuales,
  mapearRiegoApi,
  RiegoApi,
} from './telemetriaMapping';

export async function obtenerLecturasBackend(): Promise<LecturasActualesApi> {
  const lecturas = await solicitarApi<LecturaApi[]>('/api/Lecturas?limite=1000');
  return mapearLecturasActuales(lecturas);
}

export async function obtenerRiegosBackend(): Promise<Riego[]> {
  const riegos = await solicitarApi<RiegoApi[]>('/api/Riegos?limite=1000');
  return riegos.map(mapearRiegoApi);
}

export async function comprobarBackend(): Promise<boolean> {
  await solicitarApi<LecturaApi[]>('/api/Lecturas?limite=1');
  return true;
}

export async function exportarLecturasBackend(): Promise<string> {
  return descargarCsvApi('/api/Lecturas/exportar.csv');
}

/** Respuesta de POST /api/Comandos (lo que contestó la Raspberry). */
interface RespuestaComando {
  accion: string;
  status: number;
  respuesta?: { ok?: boolean; mensaje?: string } | null;
}

/**
 * Manda un comando a la Raspberry: app -> API -> IoT Hub (método directo) -> Raspberry.
 * Si la Raspberry no está conectada, la API responde 503 y aquí se lanza el error con el mensaje.
 */
async function comandoRaspberry(
  accion: 'regar' | 'detener_riego' | 'ventilador' | 'modo_auto' | 'paro_emergencia' | 'estado',
  extra: Record<string, unknown> = {},
): Promise<RespuestaComando> {
  const resultado = await solicitarApi<RespuestaComando>('/api/Comandos', {
    method: 'POST',
    body: JSON.stringify({ accion, ...extra }),
  });
  if (resultado.status >= 300 || resultado.respuesta?.ok === false) {
    throw new Error(resultado.respuesta?.mensaje ?? `La Raspberry rechazó el comando (${resultado.status}).`);
  }
  return resultado;
}

export async function lecturaActual(): Promise<LecturaSensor> {
  await espera(120);
  return simulador.lecturas();
}

export async function estadoDispositivo(): Promise<EstadoDispositivo> {
  await espera(120);
  return simulador.dispositivo();
}

export async function ultimoRiego(plantaId: string): Promise<Riego | null> {
  await espera(100);
  return simulador.ultimoRiego(plantaId) ?? null;
}

export function subscribirCambios(fn: () => void): () => void {
  simulador.iniciar();
  return simulador.suscribir(fn);
}

export async function alternarBomba(activa: boolean): Promise<EstadoDispositivo> {
  if (backendApiEnabled) await comandoRaspberry(activa ? 'regar' : 'detener_riego');
  else await espera(250);
  if (activa) {
    simulador.regarHasta('albahaca-1', UMBRALES_SEMILLA.humedadObjetivoPct);
  } else {
    simulador.detenerBomba();
  }
  return simulador.dispositivo();
}

export async function alternarVentilador(activa: boolean): Promise<EstadoDispositivo> {
  if (backendApiEnabled) await comandoRaspberry('ventilador', { encender: activa });
  else await espera(250);
  simulador.establecerVentilador(activa);
  return simulador.dispositivo();
}

export async function alternarLeds(activa: boolean): Promise<EstadoDispositivo> {
  await espera(250);
  simulador.establecerLeds(activa);
  return simulador.dispositivo();
}

export async function alternarValvula(activa: boolean): Promise<EstadoDispositivo> {
  await espera(250);
  simulador.establecerValvula(activa);
  return simulador.dispositivo();
}

export async function establecerModoAuto(modo: boolean): Promise<EstadoDispositivo> {
  if (backendApiEnabled) await comandoRaspberry('modo_auto', { activo: modo });
  else await espera(200);
  simulador.establecerModoAuto(modo);
  return simulador.dispositivo();
}

export async function paradaEmergencia(): Promise<EstadoDispositivo> {
  if (backendApiEnabled) await comandoRaspberry('paro_emergencia');
  else await espera(300);
  simulador.paradaEmergencia();
  return simulador.dispositivo();
}

export async function establecerDispositivoEnLinea(online: boolean): Promise<EstadoDispositivo> {
  await espera(150);
  simulador.dispositivoEnLinea(online);
  return simulador.dispositivo();
}

export async function historialPorPlanta(
  plantaId: string,
): Promise<{ dia: string; humedad: number; temperatura: number; luz: number; aguaMl: number }[]> {
  await espera(300);
  const dias: { dia: string; humedad: number; temperatura: number; luz: number; aguaMl: number }[] = [];
  const planta = PLANTAS_SEMILLA.find((p) => p.id === plantaId) ?? PLANTAS_SEMILLA[0];
  for (let i = 13; i >= 0; i--) {
    const fecha = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    const media = (planta.humedadOptima[0] + planta.humedadOptima[1]) / 2;
    dias.push({
      dia: fecha.toISOString().slice(0, 10),
      humedad: Number((media + Math.sin(i / 2) * 8 + (i % 3) * 1.4).toFixed(1)),
      temperatura: Number((25 + Math.sin(i / 3) * 2.2 + (i % 4) * 0.3).toFixed(1)),
      luz: Math.round(11000 + Math.cos(i) * 1800 + (i % 5) * 210),
      aguaMl: Math.round(250 + Math.sin(i / 1.6) * 120 + (i % 4) * 45),
    });
  }
  return dias;
}

export async function prediccion(plantaId: string): Promise<{
  proximoRiegoEstimado: string;
  volumenSugeridoMl: number;
  tendencia: 'creciente' | 'estable' | 'decreciente';
  resumen: string;
}> {
  await espera(200);
  const planta = PLANTAS_SEMILLA.find((p) => p.id === plantaId) ?? PLANTAS_SEMILLA[0];
  const humedad = simulador.lecturas().humedadSuelo;
  const objetivo = planta.humedadOptima[0];
  const horasRestantes = Math.max(0.5, ((humedad - objetivo) / 0.14) / 60); // ~0.14%/min de caída
  const fechaRiego = new Date(Date.now() + horasRestantes * 60 * 60 * 1000);
  return {
    proximoRiegoEstimado: fechaRiego.toISOString(),
    volumenSugeridoMl: planta.riegoSugeridoMl,
    tendencia: 'creciente',
    resumen: 'Crecimiento óptimo · Estomas hidratados',
  };
}

/**
 * Riego manual desde la app (SCRUM-58/59): manda "regar" a la Raspberry por la API.
 * La Raspberry riega hasta la humedad objetivo o el tiempo máximo y el riego real llega
 * después por la telemetría (IoT Hub -> Function -> API), con su duración y agua medidas.
 */
export async function regarAhora(
  plantaId: string,
  volumenMl: number,
  nombreOperador: string,
): Promise<Riego> {
  if (!backendApiEnabled) {
    throw new Error('Configura EXPO_PUBLIC_TELEMETRIA_API_URL para regar desde la app.');
  }
  await comandoRaspberry('regar');
  return {
    id: `comando-${Date.now()}`,
    plantaId,
    inicio: new Date().toISOString(),
    duracionSeg: 0,
    volumenMl,
    origen: 'manual',
    operadorNombre: nombreOperador,
  };
}
