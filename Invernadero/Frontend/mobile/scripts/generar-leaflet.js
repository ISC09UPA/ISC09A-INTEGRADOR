// Copia Leaflet (node_modules/leaflet/dist) a un módulo TS para que el mapa de viveros lo cargue desde la
// app y no de un CDN. Correr después de cambiar la versión de leaflet: `npm run generar:leaflet`.
const fs = require('fs');
const path = require('path');

const dist = path.join(__dirname, '..', 'node_modules', 'leaflet', 'dist');
const version = require('leaflet/package.json').version;
const js = fs.readFileSync(path.join(dist, 'leaflet.js'), 'utf8');
const css = fs.readFileSync(path.join(dist, 'leaflet.css'), 'utf8');

// Van dentro de <script>/<style> del HTML: no deben poder cerrarlos
if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw new Error('Leaflet contiene </script> o </style>');

const salida = path.join(__dirname, '..', 'src', 'components', 'mapa', 'leaflet.generado.ts');
fs.writeFileSync(
  salida,
  `// Generado por scripts/generar-leaflet.js desde leaflet@${version}. No editar a mano.\n` +
    `export const LEAFLET_VERSION = ${JSON.stringify(version)};\n` +
    `export const LEAFLET_CSS = ${JSON.stringify(css)};\n` +
    `export const LEAFLET_JS = ${JSON.stringify(js)};\n`,
);
console.log(`leaflet@${version} -> ${path.relative(process.cwd(), salida)}`);
