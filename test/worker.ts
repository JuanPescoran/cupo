import { parentPort, workerData } from 'node:worker_threads';
import { openDatabase } from '../src/db.ts';
import { join } from './helpers.ts';

const { path, code, who, gate } = workerData as { path: string; code: string; who: string; gate: Int32Array };
const db = openDatabase(path);
parentPort!.postMessage('ready');
Atomics.wait(gate, 0, 0);
join(db, code, who);
db.close();
parentPort!.postMessage('done');
