import { describe, expect, it, jest } from '@jest/globals';

jest.mock('react-native-webview', () => ({ WebView: () => null }));
jest.mock('../services/backendApi', () => ({ urlBaseApi: 'https://api.prueba' }));

import { html, jsonParaScript } from '@/components/mapa/NurseryMap';

const usuario = { latitud: 21.88, longitud: -102.29 };
const vivero = (nombre: string) => ({
  id: 'v1',
  nombre,
  latitud: 21.9,
  longitud: -102.3,
  distanciaKm: 1.2,
  especialidades: [],
  categorias: [],
  precioMedio: 0,
  abierto: true,
  horario: '',
});

describe('mapa de viveros (HTML del WebView)', () => {
  it('un nombre con "</script>" no puede cerrar el script ni inyectar código', () => {
    const malicioso = '</script><script>robar()</script>';

    const pagina = html({ usuario, viveros: [vivero(malicioso)] }, '#2e7d32');

    // Solo los 2 </script> propios (leaflet.js y el script del mapa)
    expect(pagina.match(/<\/script>/g)).toHaveLength(2);
    expect(pagina).not.toContain('<script>robar()');
  });

  it('el JSON escapado sigue siendo el mismo dato', () => {
    const dato = { nombre: 'Vivero <La Cosecha> & Co\u2028', km: 1.5 };

    const texto = jsonParaScript(dato);

    expect(texto).not.toMatch(/[<\u2028]/);
    expect(JSON.parse(texto)).toEqual(dato);
  });

  it('Leaflet se carga con verificación de integridad (SRI)', () => {
    const pagina = html({ usuario, viveros: [] }, '#2e7d32');

    expect(pagina).toMatch(/leaflet\.css" integrity="sha256-[A-Za-z0-9+/=]+" crossorigin/);
    expect(pagina).toMatch(/leaflet\.js" integrity="sha256-[A-Za-z0-9+/=]+" crossorigin/);
  });
});
