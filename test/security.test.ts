import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, randomToken, rateLimiter, TOKEN_PATTERN, verifyPassword } from '../src/security.ts';

test('el límite se cuenta por clave y se libera al pasar la ventana o al reiniciar', () => {
  let time = 0;
  const limiter = rateLimiter(2, 1000, () => time);
  assert.deepEqual([1, 2, 3].map(() => limiter.allow('a')), [true, true, false]);
  assert.equal(limiter.allow('b'), true);
  time = 999;
  assert.equal(limiter.allow('a'), false);
  time = 1000;
  assert.equal(limiter.allow('a'), true);
  limiter.allow('a');
  limiter.reset('a');
  assert.equal(limiter.allow('a'), true);
});

test('con la memoria llena se descarta la clave más antigua y se siguen admitiendo nuevas', () => {
  const limiter = rateLimiter(1, 1000, () => 0);
  for (let i = 0; i < 10_000; i++) limiter.allow(`k${i}`);
  assert.equal(limiter.allow('nueva'), true);
  assert.equal(limiter.allow('k9999'), false, 'las recientes se conservan');
  assert.equal(limiter.allow('k0'), true, 'la más antigua se olvidó');
});

test('cada hash lleva su sal, y un hash guardado dañado no deja entrar', async () => {
  const [a, b] = await Promise.all([hashPassword('una frase larga'), hashPassword('una frase larga')]);
  assert.notEqual(a, b);
  assert.equal(await verifyPassword('una frase larga', a), true);
  assert.equal(await verifyPassword('otra frase larga', a), false);
  assert.equal(await verifyPassword('una frase larga', `${a.split('.')[0]}.`), false);
});

test('los enlaces aleatorios cumplen el patrón que exigen las rutas', () => {
  const tokens = Array.from({ length: 100 }, randomToken);
  assert.ok(tokens.every((t) => TOKEN_PATTERN.test(t)));
  assert.equal(new Set(tokens).size, 100);
});
