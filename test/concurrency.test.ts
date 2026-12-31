import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { openDatabase } from '../src/db.ts';
import { ownedWorkshop } from '../src/workshops.ts';
import { workshopWith } from './helpers.ts';

// Cada hilo tiene su propia conexión y todos arrancan a la vez: es el caso de varios procesos sobre la misma base.
test('con muchas conexiones a la vez por el último cupo, solo una lo consigue', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path(tmpdir(), 'cupo-'));
  try {
    const file = path(dir, 'cupo.db');
    for (let round = 0; round < 5; round++) {
      const { db, code, id, ownerId } = await workshopWith(1, openDatabase(file));
      const gate = new Int32Array(new SharedArrayBuffer(4));
      const workers = Array.from(
        { length: 8 },
        (_, i) => new Worker(new URL('./worker.ts', import.meta.url), { workerData: { path: file, code, who: `p${i}`, gate } }),
      );
      await Promise.all(workers.map((w) => once(w, 'message')));
      const finished = Promise.all(workers.map((w) => once(w, 'message')));
      Atomics.store(gate, 0, 1);
      Atomics.notify(gate, 0);
      await finished;

      const { confirmed, waiting } = ownedWorkshop(db, ownerId, id)!;
      assert.deepEqual({ confirmed, waiting }, { confirmed: 1, waiting: 7 });
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
