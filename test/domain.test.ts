import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authenticate, createSession, deleteSession, register, sessionUser } from '../src/accounts.ts';
import { openDatabase } from '../src/db.ts';
import { randomToken } from '../src/security.ts';
import { cancel, changeCapacity, enroll, findTicket, ownedWorkshop, pageOfEnrollments } from '../src/workshops.ts';
import { join, PASSWORD, workshopWith } from './helpers.ts';

const state = (db: ReturnType<typeof openDatabase>, token: string) => {
  const ticket = findTicket(db, token)!;
  return ticket.status === 'waiting' ? `waiting ${ticket.position}` : ticket.status;
};

test('cuando se llena, los siguientes esperan en orden', async () => {
  const { db, code } = await workshopWith(2);
  const tokens = ['ana', 'beto', 'caro', 'dani'].map((who) => join(db, code, who));
  assert.deepEqual(tokens.map((t) => state(db, t)), ['confirmed', 'confirmed', 'waiting 1', 'waiting 2']);
});

test('al cancelar alguien de dentro entra el primero que esperaba', async () => {
  const { db, code } = await workshopWith(1);
  const [ana, beto, caro] = ['ana', 'beto', 'caro'].map((who) => join(db, code, who)) as [string, string, string];
  cancel(db, ana);
  assert.deepEqual([ana, beto, caro].map((t) => state(db, t)), ['cancelled', 'confirmed', 'waiting 1']);
});

test('cancelar desde la espera, o dos veces, no mete a nadie de más', async () => {
  const { db, code } = await workshopWith(1);
  const [ana, beto, caro] = ['ana', 'beto', 'caro'].map((who) => join(db, code, who)) as [string, string, string];
  cancel(db, beto);
  cancel(db, beto);
  assert.deepEqual([ana, beto, caro].map((t) => state(db, t)), ['confirmed', 'cancelled', 'waiting 1']);
});

test('subir los cupos mete a los que esperaban, en orden', async () => {
  const { db, code, id, ownerId } = await workshopWith(1);
  const tokens = ['ana', 'beto', 'caro', 'dani'].map((who) => join(db, code, who));
  assert.deepEqual(changeCapacity(db, ownerId, id, '3'), { kind: 'ok' });
  assert.deepEqual(tokens.map((t) => state(db, t)), ['confirmed', 'confirmed', 'confirmed', 'waiting 1']);
});

test('bajar de los que ya están dentro pide confirmación y manda a los últimos al inicio de la espera', async () => {
  const { db, code, id, ownerId } = await workshopWith(3);
  const tokens = ['ana', 'beto', 'caro', 'dani'].map((who) => join(db, code, who));
  assert.deepEqual(changeCapacity(db, ownerId, id, '1'), { kind: 'confirm', moved: 2 });
  assert.equal(ownedWorkshop(db, ownerId, id)!.confirmed, 3, 'sin confirmar no cambia nada');
  assert.deepEqual(changeCapacity(db, ownerId, id, '1', 2), { kind: 'ok' });
  assert.deepEqual(tokens.map((t) => state(db, t)), ['confirmed', 'waiting 1', 'waiting 2', 'waiting 3']);
});

test('una confirmación vieja no sirve si ahora afecta a más personas', async () => {
  const { db, code, id, ownerId } = await workshopWith(3);
  for (const who of ['ana', 'beto', 'caro']) join(db, code, who);
  assert.deepEqual(changeCapacity(db, ownerId, id, '1', 1), { kind: 'confirm', moved: 2 });
});

test('el mismo formulario enviado dos veces da el mismo enlace y un solo lugar', async () => {
  const { db, code, id, ownerId } = await workshopWith(5);
  const key = randomToken();
  assert.equal(join(db, code, 'ana', key), join(db, code, 'ana', key));
  assert.equal(ownedWorkshop(db, ownerId, id)!.confirmed, 1);
});

test('otro formulario con el mismo correo no revela el enlace, aunque cambie las mayúsculas', async () => {
  const { db, code } = await workshopWith(5);
  join(db, code, 'ana');
  const again = enroll(db, code, { name: 'Otra', email: 'ANA@example.com', requestKey: randomToken() });
  assert.deepEqual(again, { kind: 'duplicate' });
});

test('quien canceló puede volver, con enlace nuevo y al final de la cola', async () => {
  const { db, code } = await workshopWith(1);
  const key = randomToken();
  const first = join(db, code, 'ana', key);
  const beto = join(db, code, 'beto');
  join(db, code, 'caro');
  cancel(db, first);
  const second = join(db, code, 'ana', key);
  assert.notEqual(second, first);
  assert.deepEqual([first, beto, second].map((t) => state(db, t)), ['cancelled', 'confirmed', 'waiting 2']);
});

test('el enlace personal no se guarda en claro', async () => {
  const { db, code } = await workshopWith(1);
  const token = join(db, code, 'ana');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM enrollments').all()).includes(token));
});

test('cada organizador ve y cambia solo lo suyo', async () => {
  const { db, id, ownerId } = await workshopWith(1);
  const other = await register(db, 'otra@example.com', PASSWORD);
  assert.equal(ownedWorkshop(db, other, id), undefined);
  assert.deepEqual(changeCapacity(db, other, id, '9'), { kind: 'not-found' });
  assert.equal(ownedWorkshop(db, ownerId, id)!.capacity, 1);
});

test('el buscador ignora tildes y mayúsculas, y toma % y _ como texto', async () => {
  const { db, code, id } = await workshopWith(10);
  enroll(db, code, { name: 'José Núñez', email: 'jn@example.com', requestKey: randomToken() });
  enroll(db, code, { name: 'Rosa', email: 'rosa_1@example.com', requestKey: randomToken() });
  const found = (query: string) => pageOfEnrollments(db, id, 'confirmed', query, 1).rows.map((r) => r.name);
  assert.deepEqual(found('NUNEZ'), ['José Núñez']);
  assert.deepEqual(found('_'), ['Rosa']);
  assert.deepEqual(found('%'), []);
});

test('la clave se guarda con Argon2id y la sesión se invalida al salir', async () => {
  const db = openDatabase(':memory:');
  const id = await register(db, 'Org@Example.com', PASSWORD);
  assert.equal(await authenticate(db, 'org@example.com', PASSWORD), id);
  assert.equal(await authenticate(db, 'org@example.com', 'otra clave larga de prueba'), undefined);
  assert.equal(await authenticate(db, 'nadie@example.com', PASSWORD), undefined);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM users').all()).includes(PASSWORD));

  const session = createSession(db, id);
  assert.equal(sessionUser(db, session)?.id, id);
  db.prepare('UPDATE sessions SET expires_at = 0').run();
  assert.equal(sessionUser(db, session), undefined, 'una sesión vencida no sirve');

  const fresh = createSession(db, id);
  deleteSession(db, fresh);
  assert.equal(sessionUser(db, fresh), undefined);
});

test('rechaza datos que no tienen sentido', async () => {
  const { db, code, id, ownerId } = await workshopWith(1);
  for (const capacity of ['0', '-1', '1.5', '1e3', '10001', '']) {
    assert.throws(() => changeCapacity(db, ownerId, id, capacity), /cupos/);
  }
  const bad = [
    { name: ' ', email: 'a@b.co' },
    { name: 'x'.repeat(81), email: 'a@b.co' },
    { name: 'dos\nlíneas', email: 'a@b.co' },
    { name: 'Ana', email: 'sin-arroba' },
  ];
  for (const input of bad) assert.throws(() => enroll(db, code, { ...input, requestKey: randomToken() }));
  await assert.rejects(register(db, 'corta@example.com', '14 caracteres!'), /15/);
});
