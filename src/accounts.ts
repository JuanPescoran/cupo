import type { Db } from './db.ts';
import { hashPassword, randomToken, sha256, verifyPassword } from './security.ts';
import { InvalidInput, parseEmail, parsePassword } from './validation.ts';

export const SESSION_SECONDS = 7 * 24 * 60 * 60;

export interface User {
  id: number;
  email: string;
}

export async function register(db: Db, email: string, password: string): Promise<number> {
  const cleanEmail = parseEmail(email);
  const hash = await hashPassword(parsePassword(password));
  const result = db
    .prepare('INSERT INTO users (email, password_hash) VALUES (?, ?) ON CONFLICT (email) DO NOTHING')
    .run(cleanEmail, hash);
  if (!result.changes) throw new InvalidInput('No se pudo crear la cuenta con ese correo. Si ya la tienes, inicia sesión.');
  return Number(result.lastInsertRowid);
}

// Se verifica contra este hash cuando el correo no existe, para que la respuesta tarde lo mismo.
let decoy: Promise<string> | undefined;

/** Devuelve el id del usuario, o undefined sin decir si falló el correo o la clave. */
export async function authenticate(db: Db, email: string, password: string): Promise<number | undefined> {
  const user = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email.trim().toLowerCase()) as
    | { id: number; password_hash: string }
    | undefined;
  decoy ??= hashPassword(randomToken());
  const matches = await verifyPassword(password, user?.password_hash ?? (await decoy));
  return matches ? user?.id : undefined;
}

export function createSession(db: Db, userId: number): string {
  const token = randomToken();
  const now = Math.floor(Date.now() / 1000);
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    sha256(token),
    userId,
    now + SESSION_SECONDS,
  );
  return token;
}

export function sessionUser(db: Db, token: string | undefined): User | undefined {
  if (!token) return undefined;
  return db
    .prepare(
      `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(sha256(token), Math.floor(Date.now() / 1000)) as User | undefined;
}

export function deleteSession(db: Db, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}
