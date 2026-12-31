import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { logFailure } from '../src/log.ts';

const source = process.env.DB_PATH || 'data/cupo.db';
const folder = process.env.BACKUP_DIR || 'backups';
const target = join(folder, `cupo-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);

try {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  // Solo lectura: si la ruta está mal, falla en vez de crear y respaldar una base vacía.
  const db = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
  db.prepare('VACUUM INTO ?').run(target);
  db.close();
  // La copia trae correos y hashes de claves: mismos permisos que la base.
  chmodSync(target, 0o600);
  console.log(`Respaldo guardado en ${target}`);
} catch (error) {
  logFailure(`respaldar ${source} en ${target}`, error);
  process.exitCode = 1;
}
