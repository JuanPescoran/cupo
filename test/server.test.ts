import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

function temporary(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'cupo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

test('el servidor arranca, protege su base y se apaga limpio con SIGTERM', { timeout: 30_000 }, async (t) => {
  const path = join(temporary(t), 'datos', 'cupo.db');
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_PATH: path, PUBLIC_URL: undefined };
  const child = spawn(process.execPath, [file('../src/server.ts')], { env });
  t.after(() => child.kill('SIGKILL'));
  await once(child.stdout, 'data');

  assert.equal((await fetch(`http://127.0.0.1:${port}/entrar`)).status, 200);
  assert.equal(statSync(path).mode & 0o777, 0o600);

  const exit = once(child, 'exit');
  child.kill('SIGTERM');
  assert.deepEqual(await exit, [0, null]);
});

test('si el puerto está ocupado, termina con error y lo dice', async (t) => {
  const busy = createServer().listen(0, '127.0.0.1');
  await once(busy, 'listening');
  t.after(() => busy.close());
  const env = { ...process.env, PORT: String((busy.address() as AddressInfo).port), HOST: '127.0.0.1', DB_PATH: join(temporary(t), 'cupo.db') };
  const run = spawnSync(process.execPath, [file('../src/server.ts')], { env, encoding: 'utf8', timeout: 20_000 });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /^El puerto \d+ ya está en uso\. Prueba con otro/);
});

test('una variable mal escrita impide arrancar y dice cuál es', (t) => {
  for (const [name, value] of [['PORT', 'hola'], ['PORT', '70000'], ['PUBLIC_URL', 'cupo.example']] as const) {
    const env = { ...process.env, DB_PATH: join(temporary(t), 'cupo.db'), [name]: value };
    const run = spawnSync(process.execPath, [file('../src/server.ts')], { env, encoding: 'utf8', timeout: 20_000 });
    assert.equal(run.status, 1);
    assert.match(run.stderr, new RegExp(`^${name} debe`));
  }
});

test('el script de medición sigue funcionando con cada operación', { timeout: 120_000 }, (t) => {
  const env = { ...process.env, TMPDIR: temporary(t) };
  for (const operation of ['enroll', 'cancel', 'panel', 'search', 'export', 'capacity']) {
    const run = spawnSync(process.execPath, [file('../scripts/measure.ts'), operation, '60'], { env, encoding: 'utf8' });
    assert.equal(run.status, 0, `${operation}: ${run.stderr}`);
    assert.match(run.stdout, /medida: \d+\.\d{4}/);
  }
});
