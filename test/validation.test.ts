import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  InvalidInput,
  localNow,
  parseCapacity,
  parseEmail,
  parseName,
  parsePassword,
  parseStartsAt,
  searchable,
} from '../src/validation.ts';

test('el nombre se recorta, se une en NFC y admite hasta 80 caracteres', () => {
  assert.equal(parseName('  Ana    María  '), 'Ana María');
  assert.equal(parseName('Jose\u0301'), 'José');
  assert.equal(parseName('x'.repeat(80)).length, 80);
  assert.equal(parseName('An\u200Ba'), 'Ana');
  assert.equal(parseName('👩\u200D🏫 Rosa'), '👩\u200D🏫 Rosa');
  for (const name of ['', '\u200B', '\u3164', 'x'.repeat(81), 'a\tb', 'a\u0000b', 'a\u2028b']) {
    assert.throws(() => parseName(name), InvalidInput, JSON.stringify(name));
  }
});

test('el correo se normaliza y tiene un largo máximo de 254', () => {
  assert.equal(parseEmail('  Ana@Example.COM '), 'ana@example.com');
  const domain = '@example.com';
  assert.equal(parseEmail('a'.repeat(254 - domain.length) + domain).length, 254);
  for (const email of ['a'.repeat(255 - domain.length) + domain, 'a@b', 'a b@c.de', 'a@@c.de', 'a\u0000@c.de', 'a\u200Bb@c.de', 'a\u00ADb@c.de', '']) {
    assert.throws(() => parseEmail(email), InvalidInput, JSON.stringify(email));
  }
});

test('la clave va de 15 a 128 caracteres, contados como caracteres y no como bytes', () => {
  for (const password of ['x'.repeat(15), 'x'.repeat(128), '🙂'.repeat(15), '  con espacios  ']) {
    assert.equal(parsePassword(password), password);
  }
  for (const password of ['x'.repeat(14), 'x'.repeat(129), '🙂'.repeat(14)]) {
    assert.throws(() => parsePassword(password), InvalidInput);
  }
});

test('los cupos aceptan los extremos 1 y 10000', () => {
  assert.equal(parseCapacity('1'), 1);
  assert.equal(parseCapacity(' 10000 '), 10_000);
  for (const value of ['00000', '100000', '+5', '0x10', '5a']) assert.throws(() => parseCapacity(value), InvalidInput, value);
});

test('la fecha tiene que existir en el calendario', () => {
  const now = '2026-12-31T12:00';
  assert.equal(parseStartsAt('2028-02-29T23:59', now), '2028-02-29T23:59');
  for (const value of ['2027-02-29T10:00', '2027-04-31T10:00', '2027-13-01T10:00', '2027-01-01T24:00', '2027-01-01T10:60',
    '2027-01-01 10:00', '2027-01-01T10:00:00', '1999-01-01T10:00', '']) {
    assert.throws(() => parseStartsAt(value, now), InvalidInput, value);
  }
});

test('la fecha tiene que estar por venir', () => {
  assert.throws(() => parseStartsAt('2027-03-05T18:30', '2027-03-05T18:30'), /ya pasaron/);
  assert.equal(parseStartsAt('2027-03-05T18:31', '2027-03-05T18:30'), '2027-03-05T18:31');
  assert.equal(localNow(new Date(2027, 2, 5, 8, 5, 59)), '2027-03-05T08:05');
});

test('searchable quita tildes y mayúsculas', () => {
  assert.equal(searchable('ÁÉÍÓÚ Ñandú Ü'), 'aeiou nandu u');
});
