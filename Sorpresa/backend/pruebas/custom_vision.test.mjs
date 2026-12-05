// Login facial con Custom Vision (simulado). Levanta su propio host de pruebas en :5107
// con CV_MOCK_URL apuntando a un Custom Vision falso en :5199, así no toca el host de :5106.
//
//   node --test backend/pruebas/custom_vision.test.mjs
//
// Requiere el host compilado (dotnet build backend/pruebas/LockerSmart.HostPruebas).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PUERTO_API = 5107;
const PUERTO_CV = 5199;
const API = `http://127.0.0.1:${PUERTO_API}`;
const sufijo = crypto.randomBytes(3).toString('hex');

// ---- Custom Vision falso -----------------------------------------------------------------
const cv = { predicciones: [], llamadas: [], etiquetas: [] };
const servidorCv = http.createServer((req, res) => {
  const partes = [];
  req.on('data', (p) => partes.push(p));
  req.on('end', () => {
    const cuerpo = Buffer.concat(partes);
    cv.llamadas.push({ metodo: req.method, url: req.url, cabeceras: req.headers, cuerpo: cuerpo.toString() });
    const json = (codigo, datos) => { res.writeHead(codigo, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(datos)); };
    if (req.url.includes('/Prediction/') && req.method === 'POST') {
      if (req.headers['prediction-key'] !== 'clave-prediccion-falsa') return json(401, { code: 'Unauthorized' });
      return json(200, { predictions: cv.predicciones.map(([tagName, probability]) => ({ tagName, probability })) });
    }
    if (req.url.includes('/training/')) {
      if (req.headers['training-key'] !== 'clave-entrenamiento-falsa') return json(401, { code: 'Unauthorized' });
      if (req.url.endsWith('/tags') && req.method === 'GET') return json(200, cv.etiquetas);
      if (req.url.includes('/tags?name=') && req.method === 'POST') {
        const name = decodeURIComponent(req.url.split('name=')[1]);
        const etiqueta = { id: crypto.randomUUID(), name };
        cv.etiquetas.push(etiqueta);
        return json(200, etiqueta);
      }
      if (req.url.endsWith('/images/urls') && req.method === 'POST') return json(200, { isBatchSuccessful: true });
    }
    json(404, { error: 'ruta no simulada', url: req.url });
  });
});

let host;
before(async () => {
  await new Promise((ok) => servidorCv.listen(PUERTO_CV, '127.0.0.1', ok));
  host = spawn(process.env.DOTNET ?? 'dotnet', ['run', '--no-build', '-c', process.env.CONFIGURACION ?? 'Debug', '--', String(PUERTO_API)], {
    cwd: path.join(AQUI, 'LockerSmart.HostPruebas'),
    env: { ...process.env, CV_MOCK_URL: `http://127.0.0.1:${PUERTO_CV}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  host.stdout.on('data', (d) => { log += d; });
  host.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 90; i += 1) {
    try { if ((await fetch(`${API}/api/salud`)).ok) return; } catch { /* aún arrancando */ }
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  throw new Error(`El host de pruebas no arrancó:\n${log.slice(-2000)}`);
});

after(async () => {
  host?.kill();
  await new Promise((ok) => servidorCv.close(ok));
});

// ---- Utilidades ----------------------------------------------------------------------------
async function api(metodo, ruta, { token, json, form } = {}) {
  const r = await fetch(API + ruta, {
    method: metodo,
    headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: json ? JSON.stringify(json) : form,
  });
  const texto = await r.text();
  return { status: r.status, json: texto ? JSON.parse(texto) : null };
}

function foto(marca) {
  // Cabecera JPEG válida + marca; el Custom Vision falso responde según cv.predicciones.
  return new Blob([Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(marca.padEnd(64, '.'))])], { type: 'image/jpeg' });
}

async function loginRostro(marca) {
  const form = new FormData();
  form.append('Foto', foto(marca), 'rostro.jpg');
  return api('POST', '/api/auth/login-rostro', { form });
}

const claims = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());

async function registrar(nombre) {
  const email = `${nombre.toLowerCase().replace(/\s+/g, '.')}.${sufijo}@lockersmart.test`;
  const r = await api('POST', '/api/auth/registro', { json: { nombre, email, password: 'Clave12345' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return { ...r.json, email };
}

// ---- Pruebas -------------------------------------------------------------------------------
test('rostro reconocido: la etiqueta igual al nombre se vincula sola y entrega token facial + sesión', async () => {
  const ana = await registrar(`Ana CV ${sufijo}`);
  cv.predicciones = [[ana.usuario.nombre, 0.96], ['Desconocido', 0.03]];
  const r = await loginRostro('ana');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.usuario.id, ana.usuario.id);
  assert.equal(claims(r.json.token).face_verified, 'true');
  assert.ok(r.json.tokenSesion, 'debe incluir token de sesión normal');
  assert.equal(claims(r.json.tokenSesion).face_verified, undefined);

  const prediccion = cv.llamadas.findLast((l) => l.url.includes('/Prediction/'));
  assert.match(prediccion.url, /\/customvision\/v3\.0\/Prediction\/proyecto-prueba\/classify\/iterations\/produccion\/image$/);
  assert.equal(prediccion.cabeceras['content-type'], 'application/octet-stream');

  // Ya vinculada: un segundo login usa la misma etiqueta.
  assert.equal((await loginRostro('ana')).status, 200);
});

test('"Desconocido" se rechaza aunque tenga alta confianza', async () => {
  cv.predicciones = [['Desconocido', 0.97], ['Ana', 0.02]];
  const r = await loginRostro('extraño');
  assert.equal(r.status, 401);
  assert.match(r.json.error, /No se reconoció/);
});

test('confianza baja o resultado ambiguo se rechazan', async () => {
  const beto = await registrar(`Beto CV ${sufijo}`);
  cv.predicciones = [[beto.usuario.nombre, 0.62], ['Desconocido', 0.2]];
  assert.equal((await loginRostro('baja')).status, 401, 'por debajo del umbral 0.80');

  cv.predicciones = [[beto.usuario.nombre, 0.84], ['Otra persona', 0.75]];
  assert.equal((await loginRostro('ambiguo')).status, 401, 'margen menor a 0.20');
});

test('el administrador liga una etiqueta con otro nombre a un usuario', async () => {
  const caro = await registrar(`Caro CV ${sufijo}`);
  const admin = await api('POST', '/api/auth/login', { json: { email: 'lockeradmin', password: 'Admin#Pruebas2026' } });

  const etiqueta = `carolina-${sufijo}`;
  cv.predicciones = [[etiqueta, 0.93]];
  assert.equal((await loginRostro('caro')).status, 401, 'sin vincular aún');

  const sinPermiso = await api('PUT', `/api/auth/usuarios/${caro.usuario.id}/etiqueta-facial`, { token: caro.token, json: { etiqueta } });
  assert.equal(sinPermiso.status, 403);

  const ok = await api('PUT', `/api/auth/usuarios/${caro.usuario.id}/etiqueta-facial`, { token: admin.json.token, json: { etiqueta } });
  assert.equal(ok.status, 204);
  const r = await loginRostro('caro');
  assert.equal(r.status, 200);
  assert.equal(r.json.usuario.id, caro.usuario.id);

  const repetida = await api('PUT', `/api/auth/usuarios/${admin.json.usuario.id}/etiqueta-facial`, { token: admin.json.token, json: { etiqueta } });
  assert.equal(repetida.status, 400, 'una etiqueta no puede ser de dos usuarios');
});

test('registro con foto crea la etiqueta en Custom Vision y sube la imagen', async () => {
  const form = new FormData();
  form.append('Nombre', `Dani CV ${sufijo}`);
  form.append('Email', `dani.${sufijo}@lockersmart.test`);
  form.append('Password', 'Clave12345');
  form.append('Foto', foto('dani'), 'dani.jpg');
  const r = await api('POST', '/api/auth/registro', { form });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.usuario.tieneRostro, true);

  const etiqueta = cv.etiquetas.find((t) => t.name.includes('Dani CV'));
  assert.ok(etiqueta, 'debe crear la etiqueta');
  const subida = cv.llamadas.findLast((l) => l.url.endsWith('/images/urls'));
  assert.ok(JSON.parse(subida.cuerpo).tagIds.includes(etiqueta.id));
});
