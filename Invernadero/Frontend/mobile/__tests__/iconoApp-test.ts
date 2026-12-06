import { describe, expect, it } from '@jest/globals';
import { existsSync } from 'fs';
import { join } from 'path';
import appJson from '../app.json';

type Plugin = string | [string, Record<string, unknown>];

function opcionesDe(nombre: string): Record<string, unknown> {
  const plugin = (appJson.expo.plugins as Plugin[]).find((p) => Array.isArray(p) && p[0] === nombre);
  return (plugin as [string, Record<string, unknown>])[1];
}

describe('ícono de la app (gota con brote, fondo verde)', () => {
  it('iOS y Android usan los PNG de assets/images (ya no el ícono de ejemplo de Expo)', () => {
    const { expo } = appJson;
    expect(expo.icon).toBe('./assets/images/icon.png');
    expect(expo.ios.icon).toBe('./assets/images/icon.png');
    expect(expo.android.adaptiveIcon.backgroundColor).toBe('#2E7D32');
    expect(existsSync(join(__dirname, '..', 'assets', 'expo.icon'))).toBe(false);
  });

  it('splash verde oscuro en claro y oscuro', () => {
    const splash = opcionesDe('expo-splash-screen');
    expect(splash.backgroundColor).toBe('#1B5E20');
    expect((splash.dark as Record<string, unknown>).backgroundColor).toBe('#1B5E20');
  });

  it('notificaciones Android: ícono monocromo y color (no un cuadro gris)', () => {
    expect(opcionesDe('expo-notifications')).toMatchObject({
      defaultChannel: 'alertas',
      icon: './assets/images/android-icon-monochrome.png',
      color: '#2E7D32',
    });
  });

  it('todas las imágenes que pide app.json existen', () => {
    const rutas = JSON.stringify(appJson).match(/\.\/assets\/[^"]+\.png/g) ?? [];
    expect(rutas.length).toBeGreaterThanOrEqual(6);
    for (const ruta of rutas) expect(existsSync(join(__dirname, '..', ruta))).toBe(true);
  });
});
