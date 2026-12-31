import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type TestContext, test } from 'node:test';
import { createApp, type Options } from '../src/app.ts';
import { openDatabase } from '../src/db.ts';
import { NEXT_YEAR, PASSWORD, STARTS_AT } from './helpers.ts';
import { unzip } from './unzip.ts';

async function start(t: TestContext, options: Options = {}) {
  const db = openDatabase(':memory:');
  const server = createServer(createApp(db, { limits: { enrollmentsPerMinute: 1000 }, ...options }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const get = (path: string, cookie = '', headers: Record<string, string> = {}) =>
    fetch(base + path, { redirect: 'manual', headers: { cookie, ...headers } });
  const post = (path: string, data: Record<string, string>, cookie = '', headers: Record<string, string> = { origin: base }) =>
    fetch(base + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(data), headers: { cookie, ...headers } });

  /** Crea una cuenta con un taller y devuelve lo necesario para usarlo. */
  async function organizer(email = 'org@example.com', capacity = '2') {
    const signup = await post('/registro', { email, password: PASSWORD });
    const cookie = signup.headers.getSetCookie()[0]!.split(';')[0]!;
    const created = await post('/panel/talleres', { name: 'Cerámica', startsAt: STARTS_AT, capacity }, cookie);
    const panel = created.headers.get('location')!;
    const share = /\/t\/[\w-]{43}/.exec(await (await get(panel, cookie)).text())![0];
    return { cookie, panel, share };
  }

  const requestKey = async (share: string) => /name="requestKey" value="([\w-]{43})"/.exec(await (await get(share)).text())![1]!;
  const enroll = async (share: string, who: string) =>
    post(share, { name: who, email: `${who}@example.com`, requestKey: await requestKey(share) });

  return { base, db, get, post, organizer, enroll, requestKey };
}

test('recorrido completo: llenar, esperar, cancelar y promover', async (t) => {
  const app = await start(t);
  const { cookie, panel, share } = await app.organizer('org@example.com', '1');

  const ana = (await app.enroll(share, 'ana')).headers.get('location')!;
  const beto = (await app.enroll(share, 'beto')).headers.get('location')!;
  assert.match(await (await app.get(ana)).text(), /Estás dentro/);
  assert.match(await (await app.get(beto)).text(), /lista de espera, puesto 1/);

  assert.equal((await app.post(`${ana}/cancelar`, {})).status, 303);
  assert.match(await (await app.get(beto)).text(), /Estás dentro/);

  const page = await (await app.get(panel, cookie)).text();
  assert.match(page, /Dentro \(1\)[\s\S]*beto[\s\S]*En espera \(0\)[\s\S]*Cancelaron \(1\)[\s\S]*ana/);
});

test('cincuenta peticiones a la vez por el último cupo: entra una sola', async (t) => {
  const app = await start(t);
  const { share } = await app.organizer('org@example.com', '1');
  const key = await app.requestKey(share);
  const responses = await Promise.all(
    Array.from({ length: 50 }, (_, i) => app.post(share, { name: `p${i}`, email: `p${i}@example.com`, requestKey: key })),
  );
  assert.deepEqual([...new Set(responses.map((r) => r.status))], [303]);
  const counts = app.db.prepare('SELECT status, COUNT(*) AS n FROM enrollments GROUP BY status ORDER BY status').all();
  assert.deepEqual(counts.map((r) => ({ ...r })), [{ status: 'confirmed', n: 1 }, { status: 'waiting', n: 49 }]);
});

test('el panel, la descarga y los cambios de un taller son solo de su dueño', async (t) => {
  const app = await start(t);
  const mine = await app.organizer('a@example.com');
  const other = await app.organizer('b@example.com');

  for (const path of [mine.panel, `${mine.panel}/lista.xlsx`]) {
    assert.equal((await app.get(path, other.cookie)).status, 404);
    assert.equal((await app.get(path)).headers.get('location'), '/entrar');
  }
  assert.equal((await app.post(`${mine.panel}/cupos`, { capacity: '99' }, other.cookie)).status, 404);
  assert.match(await (await app.get(mine.panel, mine.cookie)).text(), /0 de 2/);
});

test('bajar los cupos muestra la confirmación y solo entonces cambia', async (t) => {
  const app = await start(t);
  const { cookie, panel, share } = await app.organizer();
  await app.enroll(share, 'ana');
  await app.enroll(share, 'beto');

  const ask = await app.post(`${panel}/cupos`, { capacity: '1' }, cookie);
  assert.equal(ask.status, 409);
  assert.match(await ask.text(), /name="accept" value="1"/);
  assert.equal((await app.post(`${panel}/cupos`, { capacity: '1', accept: '1' }, cookie)).status, 303);
  assert.match(await (await app.get(panel, cookie)).text(), /1 de 1<\/strong> dentro · 1 en espera/);
});

test('rechaza formularios de otro sitio y sin origen', async (t) => {
  const app = await start(t);
  const { cookie, panel } = await app.organizer();
  const attempts: Record<string, string>[] = [
    { origin: 'https://malo.example' },
    { origin: 'null' },
    {},
    { 'sec-fetch-site': 'cross-site', origin: app.base },
    { 'sec-fetch-site': 'same-site' },
  ];
  for (const headers of attempts) {
    assert.equal((await app.post(`${panel}/cupos`, { capacity: '9' }, cookie, headers)).status, 403, JSON.stringify(headers));
  }
  assert.match(await (await app.get(panel, cookie)).text(), /0 de 2/);
});

test('lo que escribe la gente no se interpreta como HTML, y las cabeceras van puestas', async (t) => {
  const app = await start(t);
  const { cookie, panel, share } = await app.organizer();
  await app.post(share, { name: '<script>alert(1)</script>', email: 'x@example.com', requestKey: await app.requestKey(share) });
  const res = await app.get(`${panel}?q="><img>`, cookie);
  const page = await res.text();
  assert.ok(!page.includes('<img>') && !page.includes('<script>'));
  assert.match(res.headers.get('content-security-policy')!, /default-src 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('la cookie de sesión es HttpOnly y SameSite, y salir la invalida en el servidor', async (t) => {
  const app = await start(t);
  const signup = await app.post('/registro', { email: 'org@example.com', password: PASSWORD });
  const header = signup.headers.getSetCookie()[0]!;
  assert.match(header, /HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(header, /Secure/);
  const cookie = header.split(';')[0]!;
  await app.post('/salir', {}, cookie);
  assert.equal((await app.get('/panel', cookie)).status, 303);
});

test('detrás de https la cookie lleva Secure y los enlaces usan la dirección pública', async (t) => {
  const app = await start(t, { publicUrl: 'https://cupo.example/' });
  const headers = { origin: 'https://cupo.example' };
  const signup = await app.post('/registro', { email: 'org@example.com', password: PASSWORD }, '', headers);
  const header = signup.headers.getSetCookie()[0]!;
  assert.match(header, /; Secure/);
  const cookie = header.split(';')[0]!;
  const created = await app.post('/panel/talleres', { name: 'x', startsAt: STARTS_AT, capacity: '1' }, cookie, headers);
  const page = await (await app.get(created.headers.get('location')!, cookie)).text();
  assert.match(page, /value="https:\/\/cupo\.example\/t\//);
});

test('frena los intentos de clave sobre una misma cuenta', async (t) => {
  const app = await start(t, { limits: { loginsPer15Minutes: 3 } });
  await app.organizer();
  const attempt = () => app.post('/entrar', { email: 'org@example.com', password: 'mala' });
  for (let i = 0; i < 3; i++) assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 429);
  assert.equal((await app.post('/entrar', { email: 'org@example.com', password: PASSWORD })).status, 429);
});

test('desde otra dirección no se puede dejar fuera al organizador', { skip: process.platform === 'darwin' }, async (t) => {
  const app = await start(t, { limits: { loginsPer15Minutes: 3 } });
  await app.organizer();
  const fromElsewhere = async () => {
    const body = new URLSearchParams({ email: 'org@example.com', password: 'mala' }).toString();
    const headers = { origin: app.base, 'content-type': 'application/x-www-form-urlencoded' };
    const attempt = request(`${app.base}/entrar`, { method: 'POST', localAddress: '127.0.0.2', headers });
    attempt.end(body);
    const [res] = await once(attempt, 'response');
    res.resume();
    return res.statusCode;
  };
  for (const status of [401, 401, 401, 429]) assert.equal(await fromElsewhere(), status);
  assert.equal((await app.post('/entrar', { email: 'org@example.com', password: PASSWORD })).status, 303);
});

test('frena a quien prueba una clave contra muchas cuentas', async (t) => {
  const app = await start(t, { limits: { loginsPerAddress: 2 } });
  const attempt = (i: number) => app.post('/entrar', { email: `persona${i}@example.com`, password: 'mala' });
  assert.deepEqual([(await attempt(1)).status, (await attempt(2)).status, (await attempt(3)).status], [401, 401, 429]);
});

test('un taller que ya empezó cierra su formulario y no recibe a nadie', async (t) => {
  const app = await start(t);
  const { share } = await app.organizer();
  const key = await app.requestKey(share);
  app.db.exec("UPDATE workshops SET starts_at = '2020-01-01T10:00'");
  const page = await (await app.get(share)).text();
  assert.match(page, /ya empezó/);
  assert.doesNotMatch(page, /<form/);
  const late = await app.post(share, { name: 'Ana', email: 'ana@example.com', requestKey: key });
  assert.equal(late.status, 409);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM enrollments').get()!.n, 0);
});

test('la descarga es un .xlsx con una fila por persona y sin fórmulas', async (t) => {
  const app = await start(t);
  const { cookie, panel, share } = await app.organizer();
  await app.post(share, { name: '=HYPERLINK("x")', email: 'x@example.com', requestKey: await app.requestKey(share) });
  const res = await app.get(`${panel}/lista.xlsx`, cookie);
  assert.match(res.headers.get('content-disposition')!, /attachment; filename="taller-\d+\.xlsx"/);
  const sheet = unzip(Buffer.from(await res.arrayBuffer())).get('xl/worksheets/sheet1.xml')!;
  assert.equal(sheet.match(/<row>/g)!.length, 2);
  assert.match(sheet, />Dentro<.*>=HYPERLINK\("x"\)<.*>x@example\.com</);
  assert.doesNotMatch(sheet, /<f>/);
});

test('peticiones raras reciben un error claro y no tumban el servidor', async (t) => {
  const app = await start(t);
  const { share } = await app.organizer();
  assert.equal((await app.get('/no-existe')).status, 404);
  assert.equal((await app.get(`/mi/${'a'.repeat(43)}`)).status, 404);
  assert.equal((await app.post(share, { name: 'x'.repeat(20_000) })).status, 413);
  const json = await fetch(app.base + share, { method: 'POST', body: '{}', headers: { origin: app.base, 'content-type': 'application/json' } });
  assert.equal(json.status, 415);
  const strange = request(`${app.base}`, { path: '//[' });
  strange.end();
  const [res] = await once(strange, 'response');
  assert.equal(res.statusCode, 404);
  res.resume();
  assert.equal((await app.get(share)).status, 200);
});

test('registro y entrada muestran el error y conservan el correo; entrar bien abre el panel', async (t) => {
  const app = await start(t);
  const weak = await app.post('/registro', { email: 'org@example.com', password: 'corta' });
  assert.equal(weak.status, 400);
  assert.match(await weak.text(), /al menos 15 caracteres/);
  await app.organizer();
  const again = await app.post('/registro', { email: 'org@example.com', password: PASSWORD });
  assert.equal(again.status, 400);
  assert.match(await again.text(), /value="org@example.com"/);
  assert.equal(again.headers.getSetCookie().length, 0);

  const login = await app.post('/entrar', { email: ' ORG@example.com ', password: PASSWORD });
  assert.equal(login.headers.get('location'), '/panel');
  const cookie = login.headers.getSetCookie()[0]!.split(';')[0]!;
  assert.equal((await app.get('/', cookie)).headers.get('location'), '/panel');
  assert.equal((await app.get('/')).headers.get('location'), '/entrar');
});

test('entrar bien reinicia la cuenta de intentos', async (t) => {
  const app = await start(t, { limits: { loginsPer15Minutes: 2 } });
  await app.organizer();
  const attempt = (password: string) => app.post('/entrar', { email: 'org@example.com', password });
  for (const [password, status] of [['mala', 401], [PASSWORD, 303], ['mala', 401], ['mala', 401], ['mala', 429]] as const) {
    assert.equal((await attempt(password)).status, status);
  }
});

test('frena las cuentas nuevas y las inscripciones seguidas desde una dirección', async (t) => {
  const app = await start(t, { limits: { signupsPerHour: 1, enrollmentsPerMinute: 1 } });
  const { share } = await app.organizer();
  assert.equal((await app.post('/registro', { email: 'b@example.com', password: PASSWORD })).status, 429);
  assert.equal((await app.enroll(share, 'ana')).status, 303);
  const slowed = await app.enroll(share, 'beto');
  assert.equal(slowed.status, 429);
  assert.match(await slowed.text(), /value="beto@example.com"/);
});

test('los errores al inscribirse se explican y conservan lo escrito', async (t) => {
  const app = await start(t);
  const { share } = await app.organizer();
  await app.enroll(share, 'ana');
  const duplicate = await app.enroll(share, 'ana');
  assert.equal(duplicate.status, 409);
  assert.match(await duplicate.text(), /ya está inscrito[\s\S]*value="ana@example.com"/);
  const invalid = await app.post(share, { name: 'Beto', email: 'mal', requestKey: await app.requestKey(share) });
  assert.equal(invalid.status, 400);
  assert.match(await invalid.text(), /correo válido[\s\S]*value="Beto"/);

  const unknown = `/t/${'a'.repeat(43)}`;
  const data = { name: 'x', email: 'x@example.com', requestKey: 'a'.repeat(43) };
  assert.equal((await app.get(unknown)).status, 404);
  assert.equal((await app.post(unknown, data)).status, 404);
  assert.equal((await app.post(unknown, { ...data, email: 'mal' })).status, 404);
  assert.equal((await app.post(`/mi/${'a'.repeat(43)}/cancelar`, {})).status, 404);
});

test('crear un taller o cambiar cupos con datos malos muestra el error y no cambia nada', async (t) => {
  const app = await start(t);
  const { cookie, panel } = await app.organizer();
  const bad = await app.post('/panel/talleres', { name: 'Telar', startsAt: `${NEXT_YEAR}-02-30T10:00`, capacity: '3' }, cookie);
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /fecha y hora válidas[\s\S]*value="Telar"/);
  const capacity = await app.post(`${panel}/cupos`, { capacity: '0' }, cookie);
  assert.equal(capacity.status, 400);
  assert.match(await capacity.text(), /Los cupos van de 1/);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM workshops').get()!.n, 1);
  assert.match(await (await app.get(panel, cookie)).text(), /0 de 2/);
  assert.match(await (await app.get(`${panel}?guardado`, cookie)).text(), /Cupos actualizados/);
});

test('el panel pagina y sus enlaces conservan la búsqueda', async (t) => {
  const app = await start(t);
  const { cookie, panel, share } = await app.organizer('org@example.com', '100');
  for (let i = 0; i < 51; i++) await app.enroll(share, `p${i}`);
  const first = await (await app.get(`${panel}?q=example`, cookie)).text();
  assert.match(first, /Página 1 de 2/);
  assert.match(first, /href="[^"]*q=example&amp;pd=2&amp;pe=1&amp;pc=1"/);
  const second = await (await app.get(`${panel}?pd=2`, cookie)).text();
  assert.match(second, /start="51"[\s\S]*p50@example.com/);
  assert.match(await (await app.get(`${panel}?q=nadie`, cookie)).text(), /Sin resultados/);
});

test('las rutas estáticas y HEAD responden', async (t) => {
  const app = await start(t);
  const css = await app.get('/estilos.css');
  assert.match(css.headers.get('content-type')!, /text\/css/);
  assert.equal((await app.get('/favicon.ico')).status, 204);
  const head = await fetch(`${app.base}/entrar`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('una falla interna responde 500 sin detalles y el registro no lleva el enlace personal', async (t) => {
  const app = await start(t);
  const { share } = await app.organizer();
  const ticket = (await app.enroll(share, 'ana')).headers.get('location')!;
  const log = t.mock.method(console, 'error', () => {});
  app.db.close();
  const res = await app.get(ticket);
  assert.equal(res.status, 500);
  assert.match(await res.text(), /Algo falló de nuestro lado/);
  const written = log.mock.calls.map((c) => String(c.arguments[0])).join('\n');
  assert.match(written, /ERROR GET/);
  assert.ok(!written.includes(ticket.slice('/mi/'.length)));
});

test('una PUBLIC_URL vacía se trata como no puesta: el enlace para compartir lleva la dirección completa', async (t) => {
  const app = await start(t, { publicUrl: '' });
  const { cookie, panel } = await app.organizer();
  const page = await (await app.get(panel, cookie)).text();
  assert.match(page, /value="http:\/\/127\.0\.0\.1:\d+\/t\//);
});

test('con un solo cupo libre la página dice «Queda 1», en singular', async (t) => {
  const app = await start(t);
  const { share } = await app.organizer('org@example.com', '1');
  assert.match(await (await app.get(share)).text(), /Queda 1 de 1 cupo\./);
});

test('la confirmación para bajar a un cupo lo dice en singular', async (t) => {
  const app = await start(t);
  const { cookie, panel, share } = await app.organizer();
  await app.enroll(share, 'ana');
  await app.enroll(share, 'beto');
  const page = await (await app.post(`${panel}/cupos`, { capacity: '1' }, cookie)).text();
  assert.doesNotMatch(page, /\b1 cupos\b/);
});
