export class InvalidInput extends Error {}

export const PASSWORD_MIN = 15;
export const PASSWORD_MAX = 128;
export const CAPACITY_MAX = 10_000;

function text(value: string, label: string, max: number): string {
  const clean = value.normalize('NFC').trim().replace(/ {2,}/g, ' ');
  if (!clean) throw new InvalidInput(`Escribe ${label}.`);
  if (clean.length > max) throw new InvalidInput(`Acorta ${label}: máximo ${max} caracteres.`);
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(clean)) throw new InvalidInput(`Hay caracteres no permitidos en ${label}.`);
  return clean;
}

export const parseName = (value: string) => text(value, 'el nombre', 80);

export function parseEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u.test(email)) {
    throw new InvalidInput('Escribe un correo válido.');
  }
  return email;
}

export function parsePassword(value: string): string {
  const length = [...value].length;
  if (length < PASSWORD_MIN) throw new InvalidInput(`La clave necesita al menos ${PASSWORD_MIN} caracteres. Una frase sirve.`);
  if (length > PASSWORD_MAX) throw new InvalidInput(`La clave admite hasta ${PASSWORD_MAX} caracteres.`);
  return value;
}

export function parseCapacity(value: string): number {
  const capacity = /^\d{1,5}$/.test(value.trim()) ? Number(value) : 0;
  if (capacity < 1 || capacity > CAPACITY_MAX) {
    throw new InvalidInput(`Los cupos van de 1 a ${CAPACITY_MAX}, en números enteros.`);
  }
  return capacity;
}

/** Fecha y hora locales, como las entrega un campo datetime-local: 2027-03-05T18:30. */
export function parseStartsAt(value: string): string {
  const valid =
    /^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}Z`)) &&
    new Date(`${value}Z`).toISOString().startsWith(value);
  if (!valid) throw new InvalidInput('Elige una fecha y hora válidas.');
  return value;
}

/** Minúsculas y sin tildes, para que «jose» encuentre a «José». */
export function searchable(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
