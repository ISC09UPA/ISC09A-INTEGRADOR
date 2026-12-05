// Pruebas de las mejoras: rentas (tarifa, cancelar, extender, finalizar, paginación),
// actividad, seguridad (política de contraseña, bloqueo, renovación, recuperación),
// push token y latido de la Raspberry.
//   node --test backend/pruebas/mejoras.test.mjs      (host local en :5106)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = process.env.API_URL ?? 'http://localhost:5106';

async function api(metodo, ruta, token, cuerpo) {
  const r = await fetch(API + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = texto; }
  return { status: r.status, json, headers: r.headers };
}

async function nuevoUsuario(clave = 'Prueba12345') {
  const email = `m.${crypto.randomBytes(4).toString('hex')}@lockersmart.test`;
  const r = await api('POST', '/api/auth/registro', null, { nombre: 'Mejoras', email, password: clave });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return { email, clave, token: r.json.token, id: r.json.usuario.id };
}
const admin = (await api('POST', '/api/auth/login', null, { email: 'lockeradmin', password: 'Admin#Pruebas2026' })).json.token;

test('contraseña débil (sin números) se rechaza', async () => {
  const r = await api('POST', '/api/auth/registro', null, { nombre: 'X', email: `d.${Date.now()}@x.test`, password: 'solotexto' });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /letras y números/);
});

test('bloqueo tras 5 contraseñas incorrectas', async () => {
  const u = await nuevoUsuario();
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await api('POST', '/api/auth/login', null, { email: u.email, password: 'Mala12345' })).status, 401);
  }
  const bloqueado = await api('POST', '/api/auth/login', null, { email: u.email, password: u.clave });
  assert.equal(bloqueado.status, 429);
  assert.equal(bloqueado.json.codigo, 'cuenta_bloqueada_temporalmente');
});

test('renovar sesión emite un token nuevo; el token facial no se renueva', async () => {
  const u = await nuevoUsuario();
  await new Promise((ok) => setTimeout(ok, 1100)); // exp distinto
  const r = await api('POST', '/api/auth/renovar', u.token);
  assert.equal(r.status, 200);
  assert.notEqual(r.json.token, u.token);
  assert.equal((await api('GET', '/api/auth/me', r.json.token)).status, 200);
  assert.equal((await api('POST', '/api/auth/renovar')).status, 401);
});

test('recuperar y restablecer contraseña con código por correo', async () => {
  const u = await nuevoUsuario();
  assert.equal((await api('POST', '/api/auth/recuperar', null, { email: u.email })).status, 202);
  assert.equal((await api('POST', '/api/auth/recuperar', null, { email: 'nadie@x.test' })).status, 202);
  const correos = (await api('GET', '/__pi/correos')).json.filter((c) => c.para === u.email);
  const codigo = correos.at(-1).texto.match(/\b(\d{6})\b/)[1];
  const malo = await api('POST', '/api/auth/restablecer', null, { email: u.email, codigo: '000000', nuevaPassword: 'Nueva12345' });
  assert.equal(malo.status, 400);
  const ok = await api('POST', '/api/auth/restablecer', null, { email: u.email, codigo, nuevaPassword: 'Nueva12345' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal((await api('POST', '/api/auth/login', null, { email: u.email, password: 'Nueva12345' })).status, 200);
  const reuso = await api('POST', '/api/auth/restablecer', null, { email: u.email, codigo, nuevaPassword: 'Otra12345' });
  assert.equal(reuso.status, 400, 'el código es de un solo uso');
});

test('push token se guarda y se borra', async () => {
  const u = await nuevoUsuario();
  assert.equal((await api('PUT', '/api/auth/me/push-token', u.token, { token: 'ExponentPushToken[prueba]' })).status, 204);
  assert.equal((await api('PUT', '/api/auth/me/push-token', u.token, { token: null })).status, 204);
});

test('renta: tarifa, extender, cancelar libera el locker, paginación y actividad', async () => {
  const u = await nuevoUsuario();
  const r = await api('POST', '/api/rentas', u.token, { pesoDeclaradoKg: 1, duracionHoras: 2 });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.costo, 30);
  const ext = await api('POST', `/api/rentas/${r.json.id}/extender`, u.token, { horas: 3 });
  assert.equal(ext.status, 200);
  assert.equal(ext.json.costo, 75);
  assert.equal(Date.parse(ext.json.fin) - Date.parse(r.json.fin), 3 * 3600 * 1000);
  assert.equal((await api('POST', `/api/rentas/${r.json.id}/extender`, u.token, { horas: 0 })).status, 400);

  const otro = await nuevoUsuario();
  assert.equal((await api('POST', `/api/rentas/${r.json.id}/cancelar`, otro.token)).status, 403);
  const can = await api('POST', `/api/rentas/${r.json.id}/cancelar`, u.token);
  assert.equal(can.status, 200);
  assert.equal(can.json.estado, 'Cancelada');
  const locker = (await api('GET', `/api/lockers/${r.json.lockerId}`, u.token)).json;
  assert.equal(locker.estado, 'Disponible');
  assert.equal((await api('POST', `/api/rentas/${r.json.id}/cancelar`, u.token)).status, 409);

  const pag = await api('GET', '/api/rentas/mis-rentas?pagina=1&tamano=1', u.token);
  assert.equal(pag.status, 200);
  assert.equal(pag.json.length, 1);
  assert.equal(pag.headers.get('x-total-count'), '1');
  assert.equal((await api('GET', '/api/rentas/mis-rentas?estado=Inventado', u.token)).status, 400);

  const act = await api('GET', '/api/actividad', u.token);
  assert.equal(act.status, 200);
  const titulos = act.json.map((i) => i.titulo);
  assert.ok(titulos.includes('Renta creada') && titulos.includes('Renta cancelada'), titulos.join(','));
  assert.equal((await api('GET', '/api/actividad', otro.token)).json.length, 0, 'no ve actividad ajena');
});

test('administrador finaliza una renta; un usuario no puede', async () => {
  const u = await nuevoUsuario();
  const r = await api('POST', '/api/rentas', u.token, { pesoDeclaradoKg: 1, duracionHoras: 1 });
  assert.equal(r.status, 201);
  assert.equal((await api('POST', `/api/rentas/${r.json.id}/finalizar`, u.token, { nota: 'x' })).status, 403);
  const fin = await api('POST', `/api/rentas/${r.json.id}/finalizar`, admin, { nota: 'Revisado en sitio' });
  assert.equal(fin.status, 200);
  assert.equal(fin.json.estado, 'Finalizada');
  assert.equal(fin.json.notaAdministrador, 'Revisado en sitio');
});

test('latido de la Raspberry marca el locker en línea', async () => {
  const antes = Date.now();
  const r = await fetch(API + '/__pi/latido', { method: 'POST' }).then((x) => x.json());
  assert.equal(r[0].resultado, 'completado');
  const l01 = (await api('GET', '/api/lockers', admin)).json.find((l) => l.codigo === 'L-01');
  assert.ok(Date.parse(l01.ultimoLatidoUtc) >= antes - 2000, JSON.stringify(l01));
});
