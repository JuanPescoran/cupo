import { argon2, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(argon2);
// Mínimo de OWASP para Argon2id: 19 MiB, 2 pasadas, 1 hilo.
const ARGON = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive('argon2id', { ...ARGON, message: password, nonce: salt });
  return `${salt.toString('base64url')}.${hash.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt = '', hash = ''] = stored.split('.');
  const expected = Buffer.from(hash, 'base64url');
  const actual = await derive('argon2id', { ...ARGON, message: password, nonce: Buffer.from(salt, 'base64url') });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Cuenta intentos por clave dentro de una ventana de tiempo. Vive en memoria: se reinicia con el proceso. */
export function rateLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, { count: number; until: number }>();
  return {
    /** Anota un intento y dice si todavía está permitido. */
    allow(key: string): boolean {
      const time = now();
      let entry = hits.get(key);
      if (!entry || entry.until <= time) {
        if (hits.size >= 10_000) {
          for (const [k, v] of hits) if (v.until <= time) hits.delete(k);
          if (hits.size >= 10_000) hits.delete(hits.keys().next().value!);
        }
        entry = { count: 0, until: time + windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      return entry.count <= max;
    },
    reset(key: string): void {
      hits.delete(key);
    },
  };
}
