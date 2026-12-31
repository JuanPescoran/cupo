import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db.ts';
import { findTicket } from '../src/workshops.ts';
import { join, workshopWith } from './helpers.ts';

const script = fileURLToPath(new URL('../scripts/backup.ts', import.meta.url));

test('el respaldo de una base en uso se puede abrir y tiene los datos', async (t) => {
  const dir = mkdtempSync(path(tmpdir(), 'cupo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, DB_PATH: path(dir, 'cupo.db'), BACKUP_DIR: path(dir, 'copias') };

  const { db, code } = await workshopWith(1, openDatabase(env.DB_PATH));
  const token = join(db, code, 'ana');
  execFileSync(process.execPath, [script], { env });
  db.close();

  const [copy] = readdirSync(env.BACKUP_DIR);
  const restored = openDatabase(path(env.BACKUP_DIR, copy!));
  assert.equal(findTicket(restored, token)?.status, 'confirmed');
  restored.close();
});

test('si no hay base que respaldar, falla y lo dice', (t) => {
  const dir = mkdtempSync(path(tmpdir(), 'cupo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, DB_PATH: path(dir, 'no-existe.db'), BACKUP_DIR: path(dir, 'copias') };
  const run = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /ERROR respaldar/);
  assert.ok(!existsSync(env.DB_PATH));
});

// La base se guarda con 0600 y su copia, que trae lo mismo, debe quedar igual de protegida.
test('la copia solo la puede leer su dueño, aunque la carpeta de respaldos ya existiera', async (t) => {
  const dir = mkdtempSync(path(tmpdir(), 'cupo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, DB_PATH: path(dir, 'cupo.db'), BACKUP_DIR: path(dir, 'copias') };
  openDatabase(env.DB_PATH).close();
  mkdirSync(env.BACKUP_DIR);
  chmodSync(env.BACKUP_DIR, 0o755);
  const previous = process.umask(0o022);
  t.after(() => process.umask(previous));
  execFileSync(process.execPath, [script], { env });

  const [copy] = readdirSync(env.BACKUP_DIR);
  assert.equal(statSync(path(env.BACKUP_DIR, copy!)).mode & 0o777, 0o600);
});
