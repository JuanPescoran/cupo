import assert from 'node:assert/strict';
import { test } from 'node:test';
import { separatorFor, toCsv } from '../src/csv.ts';
import { html } from '../src/views/html.ts';

test('usa «;» donde el decimal es la coma y «,» donde es el punto', () => {
  assert.equal(separatorFor('es-ES,es;q=0.9'), ';');
  assert.equal(separatorFor('de-DE'), ';');
  assert.equal(separatorFor('es-PE,es;q=0.9'), ',');
  assert.equal(separatorFor('en-US'), ',');
  assert.equal(separatorFor(undefined), ',');
  assert.equal(separatorFor('*'), ',');
});

test('entrecomilla, duplica las comillas y termina cada línea en CRLF', () => {
  assert.equal(toCsv([['a,b', 'di "hola"']], ','), '\uFEFF"a,b","di ""hola"""\r\n');
});

test('una celda que parece fórmula queda como texto', () => {
  for (const start of ['=', '+', '-', '@', '\t', '\r', '＝']) {
    assert.ok(toCsv([[`${start}1`]], ',').startsWith(`\uFEFF"'${start}`), JSON.stringify(start));
  }
});

test('la plantilla escapa los cinco caracteres de HTML y no escapa dos veces', () => {
  const inner = html`<b>${`<>&"'`}</b>`;
  assert.equal(html`${[inner]}${false}${undefined}${0}`.value, '<b>&lt;&gt;&amp;&quot;&#x27;</b>0');
});
