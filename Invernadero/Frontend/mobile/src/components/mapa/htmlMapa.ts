import { LEAFLET_CSS, LEAFLET_JS } from './leaflet.generado';

// HTML del mapa de viveros (Leaflet dentro del WebView). Sin dependencias de React Native para poder probarlo.
// - Leaflet va empaquetado en la app (leaflet.generado.ts), no se descarga de un CDN.
// - Los datos van como JSON escapado: un nombre de vivero con "</script>" no puede romper la página.
// - Dentro del WebView solo va el token corto de teselas (10 min, solo sirve para /api/Viveros/teselas).

export interface DatosMapa {
  usuario: { latitud: number; longitud: number };
  viveros: { id: string; nombre: string; lat: number; lon: number; km: number }[];
  seleccionado: string | null;
  color: string;
  /** https://host de la API (sin / final). */
  urlApi: string;
  tokenTeselas: string;
}

/** Mensajes que el WebView le manda a la app. */
export type MensajeMapa = { tipo: 'seleccionar'; id: string } | { tipo: 'renovarToken' };

/**
 * JSON seguro para meterlo en un <script>: "<", ">" y "&" (y los separadores de línea U+2028/U+2029)
 * van escapados como <, >, &...; JavaScript los lee igual, pero el HTML ya no ve "</script>".
 */
export function jsonParaHtml(valor: unknown): string {
  return JSON.stringify(valor)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** "https://api.ejemplo.net" a partir de la URL base de la API (null si no es http/https). */
export function origenDe(url: string | undefined | null): string | null {
  return /^(https?:\/\/[^/?#]+)/i.exec(url ?? '')?.[1]?.toLowerCase() ?? null;
}

/** Mensaje del WebView (null si no es uno de los nuestros). */
export function leerMensaje(datos: string): MensajeMapa | null {
  try {
    const m = JSON.parse(datos) as Partial<MensajeMapa> & { id?: unknown };
    if (m.tipo === 'renovarToken') return { tipo: 'renovarToken' };
    if (m.tipo === 'seleccionar' && typeof m.id === 'string') return { tipo: 'seleccionar', id: m.id };
  } catch {
    // no es JSON: se ignora
  }
  return null;
}

/** Script que la app inyecta para cambiar el token de teselas sin recargar el mapa. */
export function scriptNuevoToken(token: string): string {
  return `window.fijarTokenTeselas && window.fijarTokenTeselas(${jsonParaHtml(token)}); true;`;
}

export function htmlMapa(datos: DatosMapa): string {
  const origen = origenDe(datos.urlApi) ?? "'none'";
  // CSP: sin red salvo la API (teselas con fetch), imágenes solo blob:/data:, scripts y estilos solo los de aquí
  const csp = [
    "default-src 'none'",
    `connect-src ${origen}`,
    'img-src blob: data:',
    "style-src 'unsafe-inline'",
    "script-src 'unsafe-inline'",
  ].join('; ');

  return `<!doctype html><html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>${LEAFLET_CSS}</style>
<style>html,body,#mapa{height:100%;margin:0}.yo{width:16px;height:16px;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 0 4px #0006}</style>
</head><body><div id="mapa"></div>
<script>${LEAFLET_JS}</script>
<script>
const d = ${jsonParaHtml({ ...datos, teselas: `${datos.urlApi}/api/Viveros/teselas/{z}/{x}/{y}.png` })};
let token = d.tokenTeselas;
let renovando = false;
const avisar = (m) => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(m));
const escapar = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const CapaConToken = L.TileLayer.extend({
  createTile(coords, listo) {
    const img = document.createElement('img');
    img.alt = '';
    fetch(this.getTileUrl(coords), { headers: { Authorization: 'Bearer ' + token } })
      .then((r) => {
        if (r.status === 401 && !renovando) { renovando = true; avisar({ tipo: 'renovarToken' }); }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then((b) => {
        const url = URL.createObjectURL(b);
        img.onload = () => { URL.revokeObjectURL(url); listo(null, img); };
        img.onerror = () => { URL.revokeObjectURL(url); listo(new Error('tesela'), img); };
        img.src = url;
      })
      .catch((e) => listo(e, img));
    return img;
  },
});
const mapa = L.map('mapa', { zoomControl: false }).setView([d.usuario.latitud, d.usuario.longitud], 13);
mapa.attributionControl.setPrefix(false);
const capa = new CapaConToken(d.teselas, { maxZoom: 19, attribution: '© Microsoft Azure Maps, © TomTom' }).addTo(mapa);
window.fijarTokenTeselas = (nuevo) => { token = nuevo; renovando = false; capa.redraw(); };
L.marker([d.usuario.latitud, d.usuario.longitud], { icon: L.divIcon({ className: '', html: '<div class="yo"></div>', iconSize: [22, 22] }) })
  .addTo(mapa).bindPopup('Tú estás aquí');
const puntos = [[d.usuario.latitud, d.usuario.longitud]];
const marcas = {};
for (const v of d.viveros) {
  const m = L.circleMarker([v.lat, v.lon], { radius: 9, color: '#fff', weight: 2, fillColor: d.color, fillOpacity: 1 })
    .addTo(mapa).bindPopup('<b>' + escapar(v.nombre) + '</b><br>' + escapar(v.km) + ' km');
  m.on('click', () => avisar({ tipo: 'seleccionar', id: v.id }));
  marcas[v.id] = m;
  puntos.push([v.lat, v.lon]);
}
if (d.seleccionado && marcas[d.seleccionado]) {
  mapa.setView(marcas[d.seleccionado].getLatLng(), 15); marcas[d.seleccionado].openPopup();
} else if (puntos.length > 1) {
  mapa.fitBounds(puntos, { padding: [24, 24], maxZoom: 15 });
}
</script></body></html>`;
}
