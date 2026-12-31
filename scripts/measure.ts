/**
 * Mide una operación con `n` personas ya inscritas en un taller, contra el servidor de verdad y una base temporal.
 * Uso: node scripts/measure.ts <enroll|cancel|panel|search|export|capacity> <n>
 */
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSession, register } from '../src/accounts.ts';
import { createApp } from '../src/app.ts';
import { openDatabase, transaction } from '../src/db.ts';
import { randomToken, sha256 } from '../src/security.ts';
import { createWorkshop, ownedWorkshop } from '../src/workshops.ts';

const [operation = '', size = '1000'] = process.argv.slice(2);
const n = Number(size);
const dir = mkdtempSync(join(tmpdir(), 'cupo-medir-'));
const db = openDatabase(join(dir, 'cupo.db'));
const owner = await register(db, 'medir@example.com', 'una frase larga para medir');
// Para «capacity» casi todos esperan; en el resto, la mitad está dentro.
const capacity = operation === 'capacity' ? 1 : Math.min(10_000, Math.max(1, Math.floor(n / 2)));
const id = createWorkshop(db, owner, { name: 'Medición', startsAt: '2099-03-05T18:30', capacity: String(capacity) });
const { code } = ownedWorkshop(db, owner, id)!;
const first = randomToken();
transaction(db, () => {
  const insert = db.prepare(
    `INSERT INTO enrollments (workshop_id, name, email, search, status, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (let i = 0; i < n; i++) {
    const token = i === 0 ? first : randomToken();
    const email = `p${i}@example.com`;
    insert.run(id, `Persona ${i}`, email, `persona ${i} ${email}`, i < capacity ? 'confirmed' : 'waiting', sha256(token), new Date().toISOString());
  }
});

const server = createServer(createApp(db));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const cookie = `session=${createSession(db, owner)}`;
const post = (path: string, data: Record<string, string>) =>
  fetch(base + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(data), headers: { cookie, origin: base } });
const get = (path: string) => fetch(base + path, { headers: { cookie } });

const operations: Record<string, () => Promise<Response>> = {
  enroll: () => post(`/t/${code}`, { name: 'Nueva', email: 'nueva@example.com', requestKey: randomToken() }),
  cancel: () => post(`/mi/${first}/cancelar`, {}),
  panel: () => get(`/panel/talleres/${id}`),
  search: () => get(`/panel/talleres/${id}?q=persona+9`),
  export: () => get(`/panel/talleres/${id}/lista.xlsx`),
  capacity: () => post(`/panel/talleres/${id}/cupos`, { capacity: String(Math.min(n, 10_000)) }),
};
const run = operations[operation];
if (!run) throw new Error(`Operación desconocida: ${operation}`);

const start = performance.now();
const response = await run();
await response.arrayBuffer();
const seconds = (performance.now() - start) / 1000;
if (response.status >= 400) throw new Error(`Respondió ${response.status}`);
console.log(`medida: ${seconds.toFixed(4)}`);

server.close();
server.closeAllConnections();
db.close();
rmSync(dir, { recursive: true, force: true });
