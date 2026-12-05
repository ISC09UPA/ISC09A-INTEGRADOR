// Pruebas de WebSocket, errores y latencia contra el host local de pruebas.
//
//   1) dotnet run --project backend/pruebas/LockerSmart.HostPruebas      (puerto 5106)
//   2) node --test backend/pruebas/tiempo_real.test.mjs
//
// Variables: API_URL (http://localhost:5106), JWT_KEY_PRUEBAS (clave del host local),
//            OBJETIVO_MS (2000).  Requiere Node 22+ (WebSocket global).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = process.env.API_URL ?? 'http://localhost:5106';
const WS = API.replace(/^http/, 'ws') + '/ws';
const CLAVE = process.env.JWT_KEY_PRUEBAS ?? 'clave-solo-para-pruebas-locales-0123456789-abcdef';
const OBJETIVO = Number(process.env.OBJETIVO_MS ?? 2000);

async function api(metodo, ruta, token, cuerpo, extra = {}) {
  const t0 = performance.now();
  const r = await fetch(API + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra },
    body: cuerpo === undefined ? undefined : typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = texto; }
  return { status: r.status, json, headers: r.headers, ms: performance.now() - t0 };
}

function tokenFacial(token) {
  const [cab, cuerpo] = token.split('.');
  const datos = JSON.parse(Buffer.from(cuerpo, 'base64url').toString());
  datos.face_verified = 'true';
  const firmado = `${cab}.${Buffer.from(JSON.stringify(datos)).toString('base64url')}`;
  return `${firmado}.${crypto.createHmac('sha256', CLAVE).update(firmado).digest('base64url')}`;
}

/** Abre un WebSocket, se autentica y acumula los mensajes recibidos. */
function conectar(token) {
  return new Promise((ok, falla) => {
    const ws = new WebSocket(WS);
    const mensajes = [];
    const esperas = [];
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      m.recibido = performance.now();
      mensajes.push(m);
      for (const w of [...esperas]) if (w.pred(m)) { esperas.splice(esperas.indexOf(w), 1); w.ok(m); }
      if (m.tipo === 'bienvenida') ok(cliente);
    };
    ws.onerror = () => falla(new Error('error de WebSocket'));
    ws.onclose = (e) => { cliente.cierre = e.code; falla(new Error(`cerrado ${e.code} ${e.reason}`)); };
    ws.onopen = () => { if (token !== undefined) ws.send(JSON.stringify({ tipo: 'auth', token })); };
    const cliente = {
      ws, mensajes,
      esperar(pred, ms = 5000) {
        const ya = mensajes.find(pred);
        if (ya) return Promise.resolve(ya);
        return new Promise((ok2, falla2) => {
          const w = { pred, ok: ok2 };
          esperas.push(w);
          setTimeout(() => falla2(new Error('tiempo agotado esperando mensaje WS')), ms);
        });
      },
      cerrar() { ws.onclose = null; ws.close(); },
    };
  });
}

function cierreDe(token) {
  return new Promise((ok) => {
    const ws = new WebSocket(WS);
    ws.onopen = () => { if (token !== undefined) ws.send(JSON.stringify({ tipo: 'auth', token })); };
    ws.onclose = (e) => ok(e.code);
    ws.onerror = () => {};
  });
}

async function registrar() {
  const id = crypto.randomBytes(3).toString('hex');
  const r = await api('POST', '/api/auth/registro', null,
    { nombre: `WS ${id}`, email: `ws.${id}@lockersmart.test`, password: 'Prueba12345' });
  assert.ok([200, 201].includes(r.status), `registro ${r.status} ${JSON.stringify(r.json)}`);
  const l = await api('POST', '/api/auth/login', null, { email: `ws.${id}@lockersmart.test`, password: 'Prueba12345' });
  assert.equal(l.status, 200);
  return l.json;
}

const admin = (await api('POST', '/api/auth/login', null, { email: 'lockeradmin', password: 'Admin#Pruebas2026' })).json;

test('salud: responde con hora del servidor y base de datos', async () => {
  const r = await api('GET', '/api/salud');
  assert.equal(r.status, 200);
  assert.equal(r.json.estado, 'ok');
  assert.ok(Math.abs(Date.parse(r.json.servidorUtc) - Date.now()) < 60_000);
  assert.ok(r.ms < OBJETIVO);
});

test('errores: formato uniforme { error, codigo, traceId }', async () => {
  const r = await api('POST', '/api/auth/login', null, '{no-json');
  assert.equal(r.status, 400);
  assert.equal(typeof r.json.error, 'string');
  assert.equal(r.json.codigo, 'solicitud_invalida');
  assert.ok(r.json.traceId);
  const sinFoto = await api('POST', '/api/auth/login-rostro', null, undefined);
  assert.ok(sinFoto.status >= 400 && sinFoto.status < 500, `login-rostro sin foto -> ${sinFoto.status}`);
});

test('latencia: cabeceras Server-Timing y p95 de lecturas < objetivo', async () => {
  const tiempos = [];
  for (let i = 0; i < 40; i += 1) {
    const r = await api('GET', i % 2 ? '/api/lockers' : '/api/salud', admin.token);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('server-timing') ?? '', /app;dur=/);
    tiempos.push(r.ms);
  }
  tiempos.sort((a, b) => a - b);
  const p95 = tiempos[Math.floor(tiempos.length * 0.95)];
  console.log(`   p50=${tiempos[20].toFixed(0)} ms  p95=${p95.toFixed(0)} ms`);
  assert.ok(p95 < OBJETIVO, `p95 ${p95} ms`);
});

test('ws: sin autenticación o con token inválido se cierra con 4401', async () => {
  assert.equal(await cierreDe(undefined), 4401);
  assert.equal(await cierreDe('token-falso'), 4401);
  const [c, cu] = admin.token.split('.');
  assert.equal(await cierreDe(`${c}.${cu}.firmaAlterada`), 4401);
});

test('ws: ping/pong mide la latencia de la conexión', async () => {
  const c = await conectar(admin.token);
  const t0 = performance.now();
  c.ws.send(JSON.stringify({ tipo: 'ping', t: 7 }));
  const pong = await c.esperar((m) => m.tipo === 'pong');
  assert.equal(pong.t, 7);
  assert.ok(pong.servidorUtc);
  assert.ok(pong.recibido - t0 < OBJETIVO);
  c.ws.send('no es json');
  const err = await c.esperar((m) => m.tipo === 'error');
  assert.equal(err.datos.codigo, 'ws_mensaje_invalido');
  c.cerrar();
});

test('flujo completo en tiempo real: renta idempotente -> abrir -> Ejecutado -> devolución', async () => {
  const usuario = await registrar();
  const otro = await registrar();
  const ws = await conectar(usuario.token);
  const wsAdmin = await conectar(admin.token);
  const wsOtro = await conectar(otro.token);

  // Crear renta dos veces con la misma clave (reintento offline) => una sola renta.
  const clave = crypto.randomUUID();
  const r1 = await api('POST', '/api/rentas', usuario.token, { pesoDeclaradoKg: 1.5, duracionHoras: 1 }, { 'Idempotency-Key': clave });
  const r2 = await api('POST', '/api/rentas', usuario.token, { pesoDeclaradoKg: 1.5, duracionHoras: 1 }, { 'Idempotency-Key': clave });
  assert.equal(r1.status, 201, JSON.stringify(r1.json));
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get('idempotent-replayed'), 'true');
  assert.equal(r1.json.id, r2.json.id);
  assert.match(String(r1.json.inicio), /Z$|\+00:00$/, 'fechas en UTC explícito');
  const rentaId = r1.json.id;
  await ws.esperar((m) => m.tipo === 'renta' && m.datos.rentaId === rentaId);

  // Apertura: la confirmación llega por WebSocket sin consultar.
  const t0 = performance.now();
  const abrir = await api('POST', `/api/dispositivos/rentas/${rentaId}/abrir`, tokenFacial(usuario.token));
  assert.equal(abrir.status, 202, JSON.stringify(abrir.json));
  const fin = await ws.esperar((m) => m.tipo === 'comando' && m.datos.commandId === abrir.json.commandId &&
    ['Ejecutado', 'Rechazado', 'Expirado'].includes(m.datos.estado), 10_000);
  const total = fin.recibido - t0;
  console.log(`   apertura app->API->Pi->API->app: ${total.toFixed(0)} ms (servidor: ${fin.datos.latenciaMs} ms)`);
  assert.equal(fin.datos.estado, 'Ejecutado');
  assert.ok(total < OBJETIVO, `latencia ${total} ms`);

  // El administrador ve el comando; otro usuario no.
  await wsAdmin.esperar((m) => m.tipo === 'comando' && m.datos.commandId === abrir.json.commandId);
  assert.ok(!wsOtro.mensajes.some((m) => m.tipo === 'comando' && m.datos.commandId === abrir.json.commandId));

  // Devolución física: la app recibe la renta finalizada y el locker disponible.
  await fetch(API + '/__pi/devolver', { method: 'POST' });
  const finalizada = await ws.esperar((m) => m.tipo === 'renta' && m.datos.rentaId === rentaId && m.datos.estado === 'Finalizada');
  assert.ok(finalizada);
  await wsOtro.esperar((m) => m.tipo === 'locker' && m.datos.evento === 'DevolucionConfirmada');

  for (const c of [ws, wsAdmin, wsOtro]) c.cerrar();
});
