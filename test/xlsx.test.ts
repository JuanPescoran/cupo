import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildXlsx } from '../src/xlsx.ts';
import { unzip } from './unzip.ts';

test('el .xlsx es un ZIP íntegro con las partes que declara', () => {
  const files = unzip(buildXlsx([['Nombre', 'Correo'], ['José', 'jose@x.pe']]));
  assert.deepEqual([...files.keys()].sort(), [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/_rels/workbook.xml.rels',
    'xl/workbook.xml',
    'xl/worksheets/sheet1.xml',
  ]);
  const sheet = files.get('xl/worksheets/sheet1.xml')!;
  assert.equal(sheet.match(/<row>/g)!.length, 2);
  assert.match(sheet, /<col min="1" max="2" /);
  assert.match(sheet, />José</);
});

test('las celdas van como texto, escapadas y sin caracteres que XML no admite', () => {
  const sheet = unzip(buildXlsx([['=1+1', '<a & b>', 'x\u0000\u0008\uD800y 😀']])).get('xl/worksheets/sheet1.xml')!;
  assert.doesNotMatch(sheet, /<f>/);
  assert.equal(sheet.match(/t="inlineStr"/g)!.length, 3);
  assert.match(sheet, />=1\+1</);
  assert.match(sheet, />&lt;a &amp; b&gt;</);
  assert.match(sheet, />xy 😀</);
});

test('un texto con la forma _x0041_ queda literal', () => {
  const sheet = unzip(buildXlsx([['ana_x0041_']])).get('xl/worksheets/sheet1.xml')!;
  assert.match(sheet, />ana_x005F_x0041_</);
});
