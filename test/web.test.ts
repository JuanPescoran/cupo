import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type TestContext, test } from 'node:test';
import { createApp, type Options } from '../src/app.ts';
import { openDatabase } from '../src/db.ts';
import { PASSWORD } from './helpers.ts';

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
    const created = await post('/panel/talleres', { name: 'Cerámica', startsAt: '2027-03-05T18:30', capacity }, cookie);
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

  for (const path of [mine.panel, `${mine.panel}/lista.csv`]) {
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
  const created = await app.post('/panel/talleres', { name: 'x', startsAt: '2027-03-05T18:30', capacity: '1' }, cookie, headers);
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

test('la descarga es un CSV con BOM, con el separador del idioma y sin fórmulas', async (t) => {
  const app = await start(t);
  const { cookie, panel, share } = await app.organizer();
  await app.post(share, { name: '=HYPERLINK("x")', email: 'x@example.com', requestKey: await app.requestKey(share) });
  const res = await app.get(`${panel}/lista.csv`, cookie, { 'accept-language': 'es-ES,es;q=0.9' });
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.match(res.headers.get('content-disposition')!, /attachment/);
  assert.ok(bytes.toString('utf8').includes('"Dentro";"\'=HYPERLINK(""x"")";"x@example.com"'));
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
