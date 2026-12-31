export class InvalidInput extends Error {}

export const PASSWORD_MIN = 15;
export const PASSWORD_MAX = 128;
export const CAPACITY_MAX = 10_000;

// Caracteres de formato que no se ven. Se quedan los que unen letras y emojis (ZWNJ, ZWJ) y los de las banderas.
const INVISIBLE = /(?![\u200C\u200D\u{E0020}-\u{E007F}])\p{Cf}/gu;

function text(value: string, label: string, max: number): string {
  const clean = value.normalize('NFC').replace(INVISIBLE, '').trim().replace(/ {2,}/g, ' ');
  // Hay letras que tampoco se ven, como U+3164: por eso no basta con que quede algo.
  const visible = clean.replace(/\p{Default_Ignorable_Code_Point}/gu, '');
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(visible)) throw new InvalidInput(`Escribe ${label}.`);
  if (clean.length > max) throw new InvalidInput(`Acorta ${label}: máximo ${max} caracteres.`);
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(clean)) throw new InvalidInput(`Hay caracteres no permitidos en ${label}.`);
  return clean;
}

export const parseName = (value: string) => text(value, 'el nombre', 80);

// Sin caracteres invisibles: con uno en medio, el mismo correo pasaría por otro y ocuparía dos lugares.
const EMAIL_PART = '[^\\s@\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}]+';
const EMAIL = new RegExp(`^${EMAIL_PART}@${EMAIL_PART}\\.${EMAIL_PART}$`, 'u');

export function parseEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) {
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

/** La hora de este equipo con la forma de un campo datetime-local, para comparar como texto. */
export function localNow(date = new Date()): string {
  // sv-SE escribe 2027-03-05 18:30:00.
  return date.toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T');
}

/** Fecha y hora locales, como las entrega un campo datetime-local: 2027-03-05T18:30. */
export function parseStartsAt(value: string, now = localNow()): string {
  const valid =
    /^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}Z`)) &&
    new Date(`${value}Z`).toISOString().startsWith(value);
  if (!valid) throw new InvalidInput('Elige una fecha y hora válidas.');
  if (value <= now) throw new InvalidInput('Esa fecha y hora ya pasaron. Elige una que venga.');
  return value;
}

/** Minúsculas y sin tildes, para que «jose» encuentre a «José». */
export function searchable(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
