import assert from 'node:assert/strict';
import { test } from 'node:test';
import { html } from '../src/views/html.ts';

test('la plantilla escapa los cinco caracteres de HTML y no escapa dos veces', () => {
  const inner = html`<b>${`<>&"'`}</b>`;
  assert.equal(html`${[inner]}${false}${undefined}${0}`.value, '<b>&lt;&gt;&amp;&quot;&#x27;</b>0');
});
