/// <reference types="node" />
import { describe, expect, it } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import { htmlMapa, jsonParaHtml, leerMensaje, origenDe, scriptNuevoToken, type DatosMapa } from '../src/components/mapa/htmlMapa';
import { LEAFLET_CSS, LEAFLET_JS, LEAFLET_VERSION } from '../src/components/mapa/leaflet.generado';

const MALICIOSO = '</script><script>alert(1)</script>&<b>';

function datos(extra: Partial<DatosMapa> = {}): DatosMapa {
  return {
    usuario: { latitud: 21.88, longitud: -102.29 },
    viveros: [{ id: 'v1', nombre: MALICIOSO, lat: 21.9, lon: -102.3, km: 1.2 }],
    seleccionado: null,
    color: '#2e7d32',
    urlApi: 'https://api.prueba.net',
    tokenTeselas: 'token.corto.teselas',
    ...extra,
  };
}

/** Solo el <script> de la app (el último), sin Leaflet. */
function scriptDeLaApp(html: string): string {
  return html.slice(html.lastIndexOf('<script>'));
}

describe('jsonParaHtml', () => {
  it('escapa <, > y & como \\u003c, \\u003e y \\u0026', () => {
    expect(jsonParaHtml({ n: '</script>&' })).toBe('{"n":"\\u003c/script\\u003e\\u0026"}');
  });

  it('escapa los separadores de línea U+2028 y U+2029', () => {
    expect(jsonParaHtml('a\u2028b\u2029c')).toBe('"a\\u2028b\\u2029c"');
  });

  it('sigue siendo el mismo valor al leerlo', () => {
    const valor = { nombre: MALICIOSO, km: 1.5, lista: ['<', '>', '&', '\u2028'] };
    expect(JSON.parse(jsonParaHtml(valor))).toEqual(valor);
  });
});

describe('htmlMapa', () => {
  it('un vivero con </script> en el nombre no cierra el script de la página', () => {
    const html = htmlMapa(datos());
    const script = scriptDeLaApp(html);

    // El único </script> del script de la app es el de cierre
    expect(script.match(/<\/script/gi)).toHaveLength(1);
    expect(script).not.toContain('<script>alert(1)');
    expect(script).toContain('\\u003c/script\\u003e\\u003cscript\\u003ealert(1)');
  });

  it('el token y la URL también van escapados', () => {
    const html = htmlMapa(datos({ tokenTeselas: 'a</script>b', urlApi: 'https://api.prueba.net' }));
    expect(scriptDeLaApp(html)).toContain('a\\u003c/script\\u003eb');
  });

  it('solo lleva el token de teselas, que se manda como Bearer', () => {
    const html = htmlMapa(datos());
    expect(html).toContain('"tokenTeselas":"token.corto.teselas"');
    expect(html).toContain("Authorization: 'Bearer ' + token");
  });

  it('Leaflet va empaquetado: no se carga de ningún CDN', () => {
    const html = htmlMapa(datos());
    expect(html).not.toMatch(/unpkg|jsdelivr|cdnjs|<script\s+src=|<link[^>]+href=/i);
    expect(html).toContain(LEAFLET_JS.slice(0, 200));
  });

  it('CSP: red solo hacia la API', () => {
    const html = htmlMapa(datos());
    expect(html).toContain("default-src 'none'; connect-src https://api.prueba.net; img-src blob: data:");
  });
});

describe('leaflet.generado.ts', () => {
  it('coincide con node_modules/leaflet (corre `npm run generar:leaflet` si cambias la versión)', () => {
    const raiz = path.join(__dirname, '..', 'node_modules', 'leaflet');
    expect(LEAFLET_VERSION).toBe(JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8')).version);
    expect(LEAFLET_JS).toBe(fs.readFileSync(path.join(raiz, 'dist', 'leaflet.js'), 'utf8'));
    expect(LEAFLET_CSS).toBe(fs.readFileSync(path.join(raiz, 'dist', 'leaflet.css'), 'utf8'));
  });
});

describe('mensajes y origen', () => {
  it('origenDe', () => {
    expect(origenDe('https://API.ejemplo.net/ruta?x=1')).toBe('https://api.ejemplo.net');
    expect(origenDe('javascript:alert(1)')).toBeNull();
    expect(origenDe(undefined)).toBeNull();
  });

  it('leerMensaje solo acepta los mensajes conocidos', () => {
    expect(leerMensaje('{"tipo":"seleccionar","id":"v1"}')).toEqual({ tipo: 'seleccionar', id: 'v1' });
    expect(leerMensaje('{"tipo":"renovarToken"}')).toEqual({ tipo: 'renovarToken' });
    expect(leerMensaje('{"tipo":"abrir","url":"https://x"}')).toBeNull();
    expect(leerMensaje('v1')).toBeNull();
  });

  it('el token nuevo se inyecta escapado', () => {
    expect(scriptNuevoToken('x</script>')).toBe('window.fijarTokenTeselas && window.fijarTokenTeselas("x\\u003c/script\\u003e"); true;');
  });
});
