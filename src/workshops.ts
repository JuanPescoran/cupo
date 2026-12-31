import { type Db, transaction } from './db.ts';
import { randomToken, sha256, TOKEN_PATTERN } from './security.ts';
import { InvalidInput, localNow, parseCapacity, parseEmail, parseName, parseStartsAt, searchable } from './validation.ts';

export type Status = 'confirmed' | 'waiting' | 'cancelled';
export const PAGE_SIZE = 50;

export interface Workshop {
  id: number;
  code: string;
  name: string;
  startsAt: string;
  capacity: number;
}

export interface WorkshopSummary extends Workshop {
  confirmed: number;
  waiting: number;
}

export interface Enrollment {
  id: number;
  name: string;
  email: string;
  status: Status;
  createdAt: string;
  cancelledAt: string | null;
}

const WORKSHOP = 'w.id, w.code, w.name, w.starts_at AS startsAt, w.capacity';
const ENROLLMENT = 'id, name, email, status, created_at AS createdAt, cancelled_at AS cancelledAt';
const COUNT = (status: Status) =>
  `(SELECT COUNT(*) FROM enrollments e WHERE e.workshop_id = w.id AND e.status = '${status}')`;
const SUMMARY = `${WORKSHOP}, ${COUNT('confirmed')} AS confirmed, ${COUNT('waiting')} AS waiting`;

export function createWorkshop(db: Db, ownerId: number, input: { name: string; startsAt: string; capacity: string }): number {
  const result = db
    .prepare('INSERT INTO workshops (owner_id, code, name, starts_at, capacity) VALUES (?, ?, ?, ?, ?)')
    .run(ownerId, randomToken(), parseName(input.name), parseStartsAt(input.startsAt), parseCapacity(input.capacity));
  return Number(result.lastInsertRowid);
}

export function listWorkshops(db: Db, ownerId: number): WorkshopSummary[] {
  return db
    .prepare(`SELECT ${SUMMARY} FROM workshops w WHERE w.owner_id = ? ORDER BY w.starts_at, w.id`)
    .all(ownerId) as unknown as WorkshopSummary[];
}

/** Solo devuelve el taller si es de `ownerId`: uno ajeno y uno inexistente se ven igual. */
export function ownedWorkshop(db: Db, ownerId: number, id: number): WorkshopSummary | undefined {
  return db.prepare(`SELECT ${SUMMARY} FROM workshops w WHERE w.id = ? AND w.owner_id = ?`).get(id, ownerId) as
    | WorkshopSummary
    | undefined;
}

export function publicWorkshop(db: Db, code: string): WorkshopSummary | undefined {
  return db.prepare(`SELECT ${SUMMARY} FROM workshops w WHERE w.code = ?`).get(code) as WorkshopSummary | undefined;
}

function countConfirmed(db: Db, workshopId: number): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM enrollments WHERE workshop_id = ? AND status = 'confirmed'")
    .get(workshopId) as { n: number };
  return row.n;
}

/** Pasa adentro, por orden de llegada, a tantos de la espera como lugares libres haya. Va dentro de una transacción. */
function fillFreeSpots(db: Db, workshopId: number, capacity: number): void {
  const free = capacity - countConfirmed(db, workshopId);
  if (free <= 0) return;
  db.prepare(
    `UPDATE enrollments SET status = 'confirmed' WHERE id IN (
       SELECT id FROM enrollments WHERE workshop_id = ? AND status = 'waiting' ORDER BY id LIMIT ?)`,
  ).run(workshopId, free);
}

export type EnrollResult = { kind: 'ok'; token: string } | { kind: 'duplicate' } | { kind: 'closed' } | { kind: 'not-found' };

/** Un taller que ya empezó no recibe a nadie más. */
export const hasStarted = (startsAt: string, now = localNow()) => startsAt <= now;

/**
 * Inscribe a una persona. `requestKey` es un valor aleatorio que viaja oculto en el formulario:
 * el enlace personal sale de él, así que un doble clic lleva al mismo enlace sin que la base lo guarde en claro.
 */
export function enroll(
  db: Db,
  code: string,
  input: { name: string; email: string; requestKey: string },
  now = localNow(),
): EnrollResult {
  const name = parseName(input.name);
  const email = parseEmail(input.email);
  if (!TOKEN_PATTERN.test(input.requestKey)) throw new InvalidInput('El formulario venció. Recarga la página.');

  return transaction(db, (): EnrollResult => {
    const workshop = db.prepare('SELECT id, capacity, starts_at AS startsAt FROM workshops WHERE code = ?').get(code) as
      | { id: number; capacity: number; startsAt: string }
      | undefined;
    if (!workshop) return { kind: 'not-found' };

    let token = sha256(`${input.requestKey}\n${workshop.id}\n${email}`);
    // Si ese formulario ya sirvió para una inscripción que luego se canceló, toca el siguiente enlace de su serie:
    // es nuevo, y otro envío del mismo formulario vuelve a llegar a él.
    const cancelled = db.prepare("SELECT 1 FROM enrollments WHERE token_hash = ? AND status = 'cancelled'");
    while (cancelled.get(sha256(token))) token = sha256(`${input.requestKey}\n${token}`);
    const active = db
      .prepare("SELECT token_hash FROM enrollments WHERE workshop_id = ? AND email = ? AND status <> 'cancelled'")
      .get(workshop.id, email) as { token_hash: string } | undefined;
    if (active) return active.token_hash === sha256(token) ? { kind: 'ok', token } : { kind: 'duplicate' };
    if (hasStarted(workshop.startsAt, now)) return { kind: 'closed' };

    const status: Status = countConfirmed(db, workshop.id) < workshop.capacity ? 'confirmed' : 'waiting';
    db.prepare(
      `INSERT INTO enrollments (workshop_id, name, email, search, status, token_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(workshop.id, name, email, searchable(`${name} ${email}`), status, sha256(token), new Date().toISOString());
    return { kind: 'ok', token };
  });
}

export interface Ticket {
  workshopName: string;
  workshopCode: string;
  startsAt: string;
  name: string;
  status: Status;
  /** Puesto en la lista de espera, desde 1. Es 0 si no está esperando. */
  position: number;
}

export function findTicket(db: Db, token: string): Ticket | undefined {
  return db
    .prepare(
      `SELECT w.name AS workshopName, w.code AS workshopCode, w.starts_at AS startsAt, e.name, e.status,
         CASE WHEN e.status = 'waiting' THEN
           (SELECT COUNT(*) FROM enrollments q WHERE q.workshop_id = e.workshop_id AND q.status = 'waiting' AND q.id <= e.id)
         ELSE 0 END AS position
       FROM enrollments e JOIN workshops w ON w.id = e.workshop_id WHERE e.token_hash = ?`,
    )
    .get(sha256(token)) as Ticket | undefined;
}

/** Cancela y, si quedó un lugar, sube al primero de la espera. Cancelar dos veces no cambia nada. */
export function cancel(db: Db, token: string): boolean {
  return transaction(db, () => {
    const row = db
      .prepare(
        `SELECT e.id, e.status, w.id AS workshopId, w.capacity
         FROM enrollments e JOIN workshops w ON w.id = e.workshop_id WHERE e.token_hash = ?`,
      )
      .get(sha256(token)) as { id: number; status: Status; workshopId: number; capacity: number } | undefined;
    if (!row) return false;
    if (row.status !== 'cancelled') {
      db.prepare("UPDATE enrollments SET status = 'cancelled', cancelled_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        row.id,
      );
      fillFreeSpots(db, row.workshopId, row.capacity);
    }
    return true;
  });
}

export type CapacityResult = { kind: 'ok' } | { kind: 'confirm'; moved: number } | { kind: 'not-found' };

/**
 * Cambia los cupos. Al subir, entran los que esperaban. Al bajar de la cantidad que ya está dentro,
 * los últimos en llegar pasan al inicio de la espera, y solo si `acceptMoved` cubre a cuántos afecta.
 */
export function changeCapacity(db: Db, ownerId: number, id: number, value: string, acceptMoved = 0): CapacityResult {
  const capacity = parseCapacity(value);
  return transaction(db, (): CapacityResult => {
    if (!db.prepare('SELECT 1 FROM workshops WHERE id = ? AND owner_id = ?').get(id, ownerId)) return { kind: 'not-found' };

    const moved = countConfirmed(db, id) - capacity;
    if (moved > acceptMoved) return { kind: 'confirm', moved };
    db.prepare('UPDATE workshops SET capacity = ? WHERE id = ?').run(capacity, id);
    if (moved > 0) {
      db.prepare(
        `UPDATE enrollments SET status = 'waiting' WHERE id IN (
           SELECT id FROM enrollments WHERE workshop_id = ? AND status = 'confirmed' ORDER BY id DESC LIMIT ?)`,
      ).run(id, moved);
    }
    fillFreeSpots(db, id, capacity);
    return { kind: 'ok' };
  });
}

/** Una página de los inscritos con un estado. Quien llama ya comprobó que el taller es suyo. */
export function pageOfEnrollments(db: Db, workshopId: number, status: Status, query: string, page: number) {
  const pattern = `%${searchable(query.trim()).replace(/[\\%_]/g, '\\$&')}%`;
  const where = "workshop_id = ? AND status = ? AND search LIKE ? ESCAPE '\\'";
  const { total } = db.prepare(`SELECT COUNT(*) AS total FROM enrollments WHERE ${where}`).get(workshopId, status, pattern) as {
    total: number;
  };
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  const rows = db
    .prepare(`SELECT ${ENROLLMENT} FROM enrollments WHERE ${where} ORDER BY id LIMIT ? OFFSET ?`)
    .all(workshopId, status, pattern, PAGE_SIZE, (current - 1) * PAGE_SIZE) as unknown as Enrollment[];
  return { rows, total, page: current, pages };
}

export function allEnrollments(db: Db, workshopId: number): Enrollment[] {
  return db
    .prepare(
      `SELECT ${ENROLLMENT} FROM enrollments WHERE workshop_id = ?
       ORDER BY CASE status WHEN 'confirmed' THEN 1 WHEN 'waiting' THEN 2 ELSE 3 END, id`,
    )
    .all(workshopId) as unknown as Enrollment[];
}
