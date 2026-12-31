import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createApp } from './app.ts';
import { openDatabase } from './db.ts';
import { logFailure } from './log.ts';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) fail(`PORT debe ser un número de 1 a 65535, no «${process.env.PORT}».`);
const publicUrl = process.env.PUBLIC_URL || undefined;
if (publicUrl && !/^https?:$/.test(URL.parse(publicUrl)?.protocol ?? '')) fail(`PUBLIC_URL debe empezar con http:// o https://, no «${publicUrl}».`);
const host = process.env.HOST || '127.0.0.1';
const db = openDatabase(process.env.DB_PATH || 'data/cupo.db');
const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, createApp(db, { publicUrl }));

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') fail(`El puerto ${port} ya está en uso. Prueba con otro: PORT=3001 npm start`);
  logFailure(`abrir ${host}:${port}`, error);
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`Cupo está en http://localhost:${port}`);
  if (host !== '0.0.0.0') {
    if (!publicUrl) console.log('Los enlaces solo sirven en esta computadora. Para tu red, mira «Arrancar» en el README.');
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
