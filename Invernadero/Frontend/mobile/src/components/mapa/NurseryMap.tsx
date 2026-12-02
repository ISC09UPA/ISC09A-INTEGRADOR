import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useTema } from '@/hooks/useTema';
import { urlBaseApi } from '../../../services/backendApi';
import type { PuntoMapa } from '../../../services/viverosService';
import type { Vivero } from '../../../types';

// Mapa con Leaflet dentro de un WebView. Las teselas de Azure Maps llegan a través de la API
// (/api/Viveros/teselas/z/x/y.png), así la llave de Azure Maps nunca va dentro del APK.

interface Props {
  usuario: PuntoMapa;
  viveros: Vivero[];
  /** Vivero resaltado (se centra el mapa en él). */
  seleccionado?: string | null;
  onSeleccionar?: (id: string) => void;
}

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist';
// Hashes de integridad (SRI) de Leaflet 1.9.4: si el CDN sirviera otro archivo, el WebView no lo ejecuta
const SRI_CSS = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
const SRI_JS = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';

/**
 * JSON seguro para ir dentro de <script>: escapa "<" (un nombre de vivero con "</script>" cerraba el
 * script y podía inyectar código) y los separadores de línea U+2028/U+2029.
 */
export function jsonParaScript(valor: unknown): string {
  return JSON.stringify(valor)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function html(props: Props, colorPrimario: string): string {
  const datos = jsonParaScript({
    usuario: props.usuario,
    viveros: props.viveros.map((v) => ({ id: v.id, nombre: v.nombre, lat: v.latitud, lon: v.longitud, km: v.distanciaKm })),
    seleccionado: props.seleccionado ?? null,
    teselas: `${urlBaseApi}/api/Viveros/teselas/{z}/{x}/{y}.png`,
    color: colorPrimario,
  });
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="${LEAFLET}/leaflet.css" integrity="${SRI_CSS}" crossorigin="">
<style>html,body,#mapa{height:100%;margin:0}.yo{width:16px;height:16px;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 0 4px #0006}</style>
</head><body><div id="mapa"></div>
<script src="${LEAFLET}/leaflet.js" integrity="${SRI_JS}" crossorigin=""></script>
<script>
const d = ${datos};
const mapa = L.map('mapa', { zoomControl: false }).setView([d.usuario.latitud, d.usuario.longitud], 13);
L.tileLayer(d.teselas, { maxZoom: 19, attribution: '© Microsoft Azure Maps, © TomTom' }).addTo(mapa);
const yo = L.marker([d.usuario.latitud, d.usuario.longitud], { icon: L.divIcon({ className: '', html: '<div class="yo"></div>', iconSize: [22, 22] }) })
  .addTo(mapa).bindPopup('Tú estás aquí');
const puntos = [[d.usuario.latitud, d.usuario.longitud]];
const marcas = {};
for (const v of d.viveros) {
  const m = L.circleMarker([v.lat, v.lon], { radius: 9, color: '#fff', weight: 2, fillColor: d.color, fillOpacity: 1 })
    .addTo(mapa).bindPopup('<b>' + v.nombre.replace(/</g, '&lt;') + '</b><br>' + v.km + ' km');
  m.on('click', () => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(v.id));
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

export default function NurseryMap(props: Props) {
  const tema = useTema();
  const fuente = useMemo(
    () => ({ html: html(props, tema.primary), baseUrl: urlBaseApi ?? '' }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.usuario.latitud, props.usuario.longitud, props.viveros, props.seleccionado, tema.primary],
  );

  if (!urlBaseApi) {
    return (
      <View className="flex-1 items-center justify-center p-4" style={{ backgroundColor: tema.surfaceContainerLow }}>
        <Text style={{ color: tema.onSurfaceVariant }}>Configura la URL de la API para ver el mapa.</Text>
      </View>
    );
  }

  return (
    <WebView
      source={fuente}
      originWhitelist={['*']}
      style={{ flex: 1 }}
      onMessage={(e) => props.onSeleccionar?.(e.nativeEvent.data)}
      accessibilityLabel="Mapa de viveros cercanos"
    />
  );
}
