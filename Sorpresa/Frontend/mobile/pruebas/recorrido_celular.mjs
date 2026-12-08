// Recorrido de la app en un navegador con pantalla y user-agent de celular (Pixel 7),
// contra el host local de pruebas del backend. Omite el login facial.
//
// Requisitos:
//   1) Host:  dotnet run --project backend/pruebas/LockerSmart.HostPruebas
//   2) App:   EXPO_PUBLIC_MODO_VISTA=0 EXPO_PUBLIC_API_URL=http://localhost:5106 \
//             npx expo export --platform web --output-dir <dist>   y servir <dist> en :8081
//   3) node pruebas/recorrido_celular.mjs <carpeta-capturas>
// Variables: APP_URL (http://localhost:8081), API_URL (http://localhost:5106),
//            JWT_KEY_PRUEBAS (clave del host local, para simular la apertura sin rostro),
//            PW_CHANNEL (msedge | chrome | vacío para Chromium de Playwright).
import { chromium, devices } from 'playwright';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const APP = process.env.APP_URL ?? 'http://localhost:8081';
const API = process.env.API_URL ?? 'http://localhost:5106';
const CLAVE = process.env.JWT_KEY_PRUEBAS ?? '';
const SALIDA = process.argv[2] ?? 'capturas';
fs.mkdirSync(SALIDA, { recursive: true });

const resultados = [];
const latencias = {};
let sinRedEsperada = false;
const erroresConsola = [];
const fallasRed = [];
let n = 0;

async function paso(nombre, fn) {
  const t0 = Date.now();
  try {
    await fn();
    resultados.push({ paso: nombre, ok: true, ms: Date.now() - t0 });
    console.log(`OK    ${nombre}`);
  } catch (e) {
    resultados.push({ paso: nombre, ok: false, error: String(e.message ?? e).split('\n')[0] });
    console.log(`FALLA ${nombre}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' | ')}`);
    await page.screenshot({ path: path.join(SALIDA, `FALLA-${String(n).padStart(2, '0')}.png`) }).catch(() => {});
  }
}

async function foto(page, nombre) {
  n += 1;
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SALIDA, `${String(n).padStart(2, '0')}-${nombre}.png`) });
}

async function api(metodo, ruta, token, cuerpo) {
  const r = await fetch(API + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await r.text();
  return { status: r.status, json: texto ? JSON.parse(texto) : null };
}

function tokenFacialDePrueba(token) {
  const [cab, cuerpo] = token.split('.');
  const datos = JSON.parse(Buffer.from(cuerpo, 'base64url').toString());
  datos.face_verified = 'true';
  datos.exp = Math.floor(Date.now() / 1000) + 600;
  const firmado = `${cab}.${Buffer.from(JSON.stringify(datos)).toString('base64url')}`;
  const firma = crypto.createHmac('sha256', CLAVE).update(firmado).digest('base64url');
  return `${firmado}.${firma}`;
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'es-MX' });
const page = await context.newPage();
page.on('console', (m) => { if (m.type() === 'error') erroresConsola.push(m.text()); });
page.on('pageerror', (e) => erroresConsola.push('pageerror: ' + e.message));
// Confirmaciones (abrir locker, cancelar renta, cerrar sesión) se aceptan como lo haría el usuario.
const dialogos = [];
page.on('dialog', (d) => { dialogos.push(d.message()); void d.accept(); });
page.on('response', (r) => {
  if (r.url().startsWith(API) && r.status() >= 500) fallasRed.push(`${r.status()} ${r.request().method()} ${r.url()}`);
});
page.on('requestfailed', (r) => {
  // Las fallas durante la prueba sin conexión son esperadas.
  if (r.url().startsWith(API) && !sinRedEsperada) fallasRed.push(`FALLÓ ${r.method()} ${r.url()} ${r.failure()?.errorText}`);
});

const sufijo = crypto.randomBytes(3).toString('hex');
const usuario = { nombre: 'Ana Celular', email: `ana.${sufijo}@lockersmart.test`, clave: 'AnaCelular123' };
let rentaId = null;
let rentaSincronizada = null;

await paso('Pantalla de login carga', async () => {
  await page.goto(APP + '/login', { waitUntil: 'networkidle' });
  await page.getByText('Entrar', { exact: true }).waitFor();
  // El indicador refleja el estado real del backend (/api/salud), no un texto fijo.
  await page.locator('[data-testid=estado-servidor]:visible', { hasText: 'En línea' }).waitFor({ timeout: 8000 });
  await foto(page, 'login');
});

await paso('Login con contraseña incorrecta muestra error', async () => {
  await page.getByPlaceholder('tu@correo.com').fill('nadie@lockersmart.test');
  await page.getByPlaceholder('Tu contraseña').fill('incorrecta123');
  await page.getByText('Entrar', { exact: true }).click();
  await page.waitForTimeout(1500);
  if (!page.url().includes('/login')) throw new Error('No debió entrar');
  await foto(page, 'login-error');
});

await paso('Registro de usuario sin foto', async () => {
  await page.getByText('Regístrate').click();
  await page.waitForURL(/registro/);
  const campos = page.locator('input:visible');
  await campos.nth(0).fill(usuario.nombre);
  await campos.nth(1).fill(usuario.email);
  await campos.nth(2).fill(usuario.clave);
  await foto(page, 'registro');
  await page.getByText('Registrarme', { exact: true }).click();
  await page.waitForURL((u) => !u.pathname.includes('registro'), { timeout: 15000 });
  await page.waitForLoadState('networkidle');
  await foto(page, 'inicio');
});

await paso('Lista de lockers', async () => {
  await page.goto(APP + '/lockers', { waitUntil: 'networkidle' });
  await page.getByText('L-01').first().waitFor({ timeout: 10000 });
  await foto(page, 'lockers');
});

await paso('Validación: renta con peso 0 no se crea', async () => {
  await page.goto(APP + '/rentas/nueva', { waitUntil: 'networkidle' });
  await page.getByPlaceholder('Ej. 4.5').fill('0');
  await page.getByPlaceholder('Ej. 24').fill('2');
  await page.getByText('Crear renta', { exact: true }).click();
  await page.waitForTimeout(1200);
  if (await page.getByText('Ver detalle de la renta').count()) throw new Error('Se creó con peso 0');
  await foto(page, 'renta-invalida');
});

await paso('Crear renta (2.5 kg, 2 h)', async () => {
  await page.getByPlaceholder('Ej. 4.5').fill('2.5');
  await page.getByPlaceholder('Ej. 24').fill('2');
  await page.getByText('Crear renta', { exact: true }).click();
  await page.getByText('Ver detalle de la renta').waitFor({ timeout: 10000 });
  await foto(page, 'renta-creada');
});

await paso('Detalle de la renta (apertura pide rostro)', async () => {
  await page.getByText('Ver detalle de la renta').click();
  await page.waitForURL(/rentas\/\d+/);
  rentaId = Number(page.url().match(/rentas\/(\d+)/)[1]);
  await page.waitForLoadState('networkidle');
  await foto(page, 'renta-detalle');
});

await paso('Mis rentas muestra la renta activa', async () => {
  await page.goto(APP + '/rentas', { waitUntil: 'networkidle' });
  await page.getByText(/Activa/i).first().waitFor({ timeout: 10000 });
  await foto(page, 'mis-rentas');
});

await paso('Apertura (token facial simulado) -> Raspberry -> Ejecutado', async () => {
  if (!CLAVE) throw new Error('Sin JWT_KEY_PRUEBAS');
  const login = await api('POST', '/api/auth/login', null, { email: usuario.email, password: usuario.clave });
  const r = await api('POST', `/api/dispositivos/rentas/${rentaId}/abrir`, tokenFacialDePrueba(login.json.token));
  if (r.status !== 202) throw new Error(`abrir ${r.status}`);
  let estado = '';
  for (let i = 0; i < 30 && !['Ejecutado', 'Rechazado', 'Expirado'].includes(estado); i += 1) {
    await new Promise((ok) => setTimeout(ok, 500));
    estado = (await api('GET', `/api/dispositivos/comandos/${r.json.commandId}`, login.json.token)).json.estado;
  }
  if (estado !== 'Ejecutado') throw new Error(`estado ${estado}`);
  await page.goto(`${APP}/rentas/${rentaId}`, { waitUntil: 'networkidle' });
  await foto(page, 'renta-abierta');
});

await paso('WebSocket: la app queda conectada al backend', async () => {
  let conectados = 0;
  for (let i = 0; i < 20 && conectados < 1; i += 1) {
    conectados = (await api('GET', '/api/salud')).json.tiempoReal.conectados;
    if (conectados < 1) await page.waitForTimeout(250);
  }
  if (conectados < 1) throw new Error('sin conexiones WebSocket');
});

await paso('Devolución en la Raspberry -> la app muestra Finalizada sin recargar (< 2 s)', async () => {
  await page.getByText(/Activa/i).first().waitFor({ timeout: 10000 });
  const t0 = Date.now();
  const d = await fetch(API + '/__pi/devolver', { method: 'POST' }).then((x) => x.json());
  if (!d.some((x) => x.evento.tipo === 'DevolucionConfirmada' && x.resultado === 'completado')) {
    throw new Error(JSON.stringify(d));
  }
  await page.getByText(/Finalizada/i).first().waitFor({ timeout: 2000 });
  latencias.devolucionEnPantallaMs = Date.now() - t0;
  console.log(`      devolución visible en la app en ${latencias.devolucionEnPantallaMs} ms`);
  await foto(page, 'renta-finalizada');
});

await paso('Sin conexión: lockers desde datos guardados y aviso visible', async () => {
  await page.goto(APP + '/lockers', { waitUntil: 'networkidle' });
  await page.getByText('L-01').first().waitFor({ timeout: 10000 });
  sinRedEsperada = true;
  await context.setOffline(true);
  await page.getByRole('tab', { name: /Inicio/ }).click();
  await page.getByRole('tab', { name: /Lockers/ }).click();
  await page.locator('[data-testid=barra-conexion]:visible').first().waitFor({ timeout: 8000 });
  await page.getByText('L-01').first().waitFor({ timeout: 5000 });
  await foto(page, 'offline-lockers');
});

await paso('Sin conexión: la renta nueva queda guardada para enviarse', async () => {
  await page.getByRole('tab', { name: /Rentas/ }).click();
  await page.getByText('Crear nueva renta', { exact: true }).click();
  await page.getByPlaceholder('Ej. 4.5').fill('1.2');
  await page.getByPlaceholder('Ej. 24').fill('1');
  await page.getByText('Crear renta', { exact: true }).click();
  await page.getByText('Sin conexión: renta guardada').waitFor({ timeout: 8000 });
  await page.locator('[data-testid=rentas-pendientes]:visible').first().waitFor();
  await foto(page, 'offline-renta-en-cola');
});

await paso('Al volver la conexión la renta pendiente se envía sola (sin duplicados)', async () => {
  await context.setOffline(false);
  setTimeout(() => { sinRedEsperada = false; }, 8000);
  await page.getByTestId('rentas-pendientes').first().waitFor({ state: 'detached', timeout: 20000 });
  const login = await api('POST', '/api/auth/login', null, { email: usuario.email, password: usuario.clave });
  const mias = await api('GET', '/api/rentas/mis-rentas', login.json.token);
  const nuevas = mias.json.filter((r) => r.pesoDeclaradoKg === 1.2);
  if (nuevas.length !== 1) throw new Error(`rentas de 1.2 kg: ${nuevas.length}`);
  await foto(page, 'online-renta-sincronizada');
});

await paso('Detalle: extender +1 h muestra el nuevo costo', async () => {
  const login = await api('POST', '/api/auth/login', null, { email: usuario.email, password: usuario.clave });
  const mias = await api('GET', '/api/rentas/mis-rentas', login.json.token);
  const renta = mias.json.find((r) => r.pesoDeclaradoKg === 1.2);
  rentaSincronizada = renta;
  await page.goto(`${APP}/rentas/${renta.id}`, { waitUntil: 'networkidle' });
  await page.locator('[data-testid=extender-1]:visible').first().click();
  await page.getByText(/Se agregaron 1 h \(\$\d+\.\d{2} MXN\) a tu renta\./).first().waitFor({ timeout: 8000 });
  const despues = (await api('GET', `/api/rentas/${renta.id}`, login.json.token)).json;
  if (!(new Date(despues.fin) > new Date(renta.fin))) throw new Error('fin no cambió');
  if (!(Number(despues.costo) > Number(renta.costo))) throw new Error(`costo ${renta.costo} -> ${despues.costo}`);
  await page.getByText(`$${Number(despues.costo).toFixed(2)} MXN`).first().waitFor({ timeout: 5000 });
  await foto(page, 'renta-extendida');
});

await paso('Detalle: cancelar renta (confirmación) la deja Cancelada', async () => {
  const antes = dialogos.length;
  await page.locator('[data-testid=cancelar-renta]:visible').first().click();
  await page.getByText(/Cancelada/).first().waitFor({ timeout: 8000 });
  if (dialogos.length === antes) throw new Error('no pidió confirmación');
  const login = await api('POST', '/api/auth/login', null, { email: usuario.email, password: usuario.clave });
  const r = (await api('GET', `/api/rentas/${rentaSincronizada.id}`, login.json.token)).json;
  if (r.estado !== 'Cancelada' || Number(r.costo) !== 0) throw new Error(JSON.stringify(r));
  await foto(page, 'renta-cancelada');
});

await paso('Actividad y perfil', async () => {
  await page.goto(APP + '/actividad', { waitUntil: 'networkidle' });
  await page.locator('[data-testid=actividad-item]:visible').first().waitFor({ timeout: 10000 });
  const items = await page.locator('[data-testid=actividad-item]:visible').count();
  if (items < 3) throw new Error(`solo ${items} elementos de actividad`);
  await foto(page, 'actividad');
  await page.goto(APP + '/perfil', { waitUntil: 'networkidle' });
  await page.getByText(usuario.email).first().waitFor({ timeout: 10000 });
  await foto(page, 'perfil');
});

await paso('Cerrar sesión', async () => {
  await page.getByText('Cerrar sesión', { exact: true }).click();
  await page.waitForURL(/login/, { timeout: 10000 });
});

await paso('Recuperar contraseña con código enviado por correo', async () => {
  await page.locator('[data-testid=enlace-recuperar]:visible').first().click();
  await page.waitForURL(/recuperar/);
  await page.locator('[data-testid=recuperar-correo]:visible').fill(usuario.email);
  await page.locator('[data-testid=recuperar-enviar]:visible').click();
  await page.locator('[data-testid=recuperar-codigo]:visible').waitFor({ timeout: 8000 });
  const correos = (await api('GET', '/__pi/correos')).json.filter((c) => c.para === usuario.email);
  const codigo = correos.at(-1)?.texto.match(/\b(\d{6})\b/)?.[1];
  if (!codigo) throw new Error('no llegó el código');
  usuario.clave = 'NuevaClave2026';
  await page.locator('[data-testid=recuperar-codigo]:visible').fill(codigo);
  await page.locator('[data-testid=recuperar-nueva]:visible').fill(usuario.clave);
  await page.locator('[data-testid=recuperar-confirmacion]:visible').fill(usuario.clave);
  await page.locator('[data-testid=recuperar-cambiar]:visible').click();
  await page.getByText('Contraseña actualizada').first().waitFor({ timeout: 8000 });
  const login = await api('POST', '/api/auth/login', null, { email: usuario.email, password: usuario.clave });
  if (login.status !== 200) throw new Error(`login con nueva clave ${login.status}`);
  await foto(page, 'recuperar-listo');
  await page.locator('[data-testid=recuperar-ir-login]:visible').click();
  await page.waitForURL(/login/);
});

await paso('Login como administrador', async () => {
  // Por si el cierre de sesión falló: sesión limpia.
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(APP + '/login', { waitUntil: 'networkidle' });
  await page.getByPlaceholder('tu@correo.com').fill('lockeradmin');
  await page.getByPlaceholder('Tu contraseña').fill('Admin#Pruebas2026');
  await page.getByText('Entrar', { exact: true }).click();
  await page.waitForURL((u) => !u.pathname.includes('login'), { timeout: 15000 });
  await page.waitForLoadState('networkidle');
  await foto(page, 'admin-inicio');
});

await paso('Administrador: lockers y rentas', async () => {
  await page.goto(APP + '/lockers', { waitUntil: 'networkidle' });
  await foto(page, 'admin-lockers');
  await page.goto(APP + '/rentas', { waitUntil: 'networkidle' });
  await foto(page, 'admin-rentas');
});

await paso('Sesión persiste al recargar', async () => {
  await page.reload({ waitUntil: 'networkidle' });
  if (page.url().includes('/login')) throw new Error('Perdió la sesión');
});

await browser.close();
const resumen = { resultados, latencias, erroresConsola, fallasRed };
fs.writeFileSync(path.join(SALIDA, 'resultado.json'), JSON.stringify(resumen, null, 2));
console.log(`\n${resultados.filter((r) => r.ok).length}/${resultados.length} pasos OK`);
console.log(`Errores de consola: ${erroresConsola.length}  Fallas 5xx/red: ${fallasRed.length}`);
for (const e of [...new Set(erroresConsola)].slice(0, 10)) console.log('  consola:', e.slice(0, 200));
for (const e of fallasRed.slice(0, 10)) console.log('  red:', e);
process.exit(resultados.every((r) => r.ok) ? 0 : 1);
