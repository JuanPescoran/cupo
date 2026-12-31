import { register } from '../src/accounts.ts';
import { type Db, openDatabase } from '../src/db.ts';
import { randomToken } from '../src/security.ts';
import { createWorkshop, enroll, ownedWorkshop } from '../src/workshops.ts';

export const PASSWORD = 'una frase larga de prueba';
/** Siempre por venir: un taller que ya empezó no recibe a nadie. */
export const NEXT_YEAR = new Date().getFullYear() + 1;
export const STARTS_AT = `${NEXT_YEAR}-03-05T18:30`;

export async function workshopWith(capacity: number, db: Db = openDatabase(':memory:')) {
  const ownerId = await register(db, `org-${randomToken()}@example.com`, PASSWORD);
  const id = createWorkshop(db, ownerId, { name: 'Cerámica', startsAt: STARTS_AT, capacity: String(capacity) });
  const { code } = ownedWorkshop(db, ownerId, id)!;
  return { db, ownerId, id, code };
}

export function join(db: Db, code: string, who: string, requestKey = randomToken()): string {
  const result = enroll(db, code, { name: who, email: `${who}@example.com`, requestKey });
  if (result.kind !== 'ok') throw new Error(`No se pudo inscribir a ${who}: ${result.kind}`);
  return result.token;
}
