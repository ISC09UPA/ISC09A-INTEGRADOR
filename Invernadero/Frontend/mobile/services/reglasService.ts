import { backendApiEnabled } from './backendApi';
import { espera, escribir, leer } from './bd';
import { nuevoIdRegla } from './ids';
import { ajustesDeRegla, esReglaDeRaspberry, REGLA_RIEGO, sincronizarConRaspberry } from './reglasRaspberry';
import { establecerModoAuto, estadoDispositivo, guardarAjustesRaspberry } from './telemetriaService';
import type { Regla, Umbrales } from '../types';

// Reglas SI/ENTONCES. Con la API, las que ejecuta la Raspberry (riego por sequedad, ventilador y
// depósito bajo) muestran y cambian sus umbrales reales; las demás solo existen en este teléfono.
// Sin la API (demo) todas son locales, como antes.

const ORDEN = { alta: 0, media: 1, baja: 2 } as const;

export async function listarReglas(): Promise<Regla[]> {
  if (!backendApiEnabled) await espera(280);
  const bd = await leer();
  const locales = [...bd.reglas].sort((a, b) => ORDEN[a.prioridad] - ORDEN[b.prioridad]);
  if (!backendApiEnabled) return locales;

  // Si la Raspberry no contesta, se muestran los últimos umbrales guardados
  const estado = await estadoDispositivo().catch(() => null);
  return sincronizarConRaspberry(locales, estado?.ajustes, estado?.modoAuto);
}

export async function guardarRegla(
  regla: Omit<Regla, 'id'> & { id?: string },
): Promise<Regla> {
  const id = regla.id ?? nuevoIdRegla();
  let final: Regla = { ...regla, id };

  // Primero la Raspberry: si rechaza el cambio, no se guarda nada en el teléfono
  const cambios = backendApiEnabled ? ajustesDeRegla(final) : null;
  if (cambios) {
    const ajustes = await guardarAjustesRaspberry(cambios);
    final = sincronizarConRaspberry([final], ajustes, undefined)[0];
  } else if (!backendApiEnabled) {
    await espera(450);
  }

  await escribir((bd) => {
    const indice = bd.reglas.findIndex((r) => r.id === id);
    if (indice >= 0) bd.reglas[indice] = final;
    else bd.reglas.push(final);
  });
  return final;
}

export async function alternarRegla(id: string, activa: boolean): Promise<void> {
  if (backendApiEnabled && id === REGLA_RIEGO) {
    // El switch del riego por sequedad pausa o reanuda el riego automático de la Raspberry
    await establecerModoAuto(activa);
  } else if (backendApiEnabled && esReglaDeRaspberry(id)) {
    throw new Error('La Raspberry siempre ejecuta esta regla: puedes cambiar su umbral, pero no apagarla.');
  } else if (!backendApiEnabled) {
    await espera(250);
  }

  await escribir((bd) => {
    const regla = bd.reglas.find((r) => r.id === id);
    if (regla && !regla.bloqueadaPorSeguridad) regla.activa = activa;
  });
}

export async function probarRegla(id: string): Promise<string> {
  await espera(600);
  const bd = await leer();
  const regla = bd.reglas.find((r) => r.id === id);
  if (!regla) throw new Error('Regla no encontrada');
  return `Pulso de prueba enviado a la RPi para "${regla.nombre}" (GPIO simulado, 3 s).`;
}

export async function eliminarRegla(id: string): Promise<void> {
  if (backendApiEnabled && esReglaDeRaspberry(id)) {
    throw new Error('Esta regla la ejecuta la Raspberry y no se puede eliminar.');
  }
  if (!backendApiEnabled) await espera(300);
  await escribir((bd) => {
    bd.reglas = bd.reglas.filter((r) => r.id !== id);
  });
}

export async function obtenerUmbrales(): Promise<Umbrales> {
  await espera(200);
  const bd = await leer();
  return { ...bd.umbrales };
}

export async function guardarUmbrales(umbrales: Umbrales): Promise<void> {
  await espera(300);
  await escribir((bd) => {
    bd.umbrales = { ...umbrales };
  });
}
