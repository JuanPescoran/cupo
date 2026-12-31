import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createApp } from './app.ts';
import { openDatabase } from './db.ts';
import { logFailure } from './log.ts';

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const db = openDatabase(process.env.DB_PATH || 'data/cupo.db');
const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, createApp(db, { publicUrl: process.env.PUBLIC_URL }));

server.on('error', (error) => {
  logFailure(`abrir ${host}:${port}`, error);
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`Cupo está en http://localhost:${port}`);
  if (host !== '0.0.0.0') {
    if (!process.env.PUBLIC_URL) console.log('Los enlaces solo sirven en esta computadora. Para tu red, mira «Arrancar» en el README.');
    return;
  }
  console.log('Para que los enlaces sirvan a otras personas de tu red, abre Cupo con una de estas direcciones:');
  for (const net of Object.values(networkInterfaces()).flat()) {
    if (net?.family === 'IPv4' && !net.internal) console.log(`  http://${net.address}:${port}`);
  }
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => db.close());
    server.closeAllConnections();
  });
}
