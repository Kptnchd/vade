import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readXlsx } from '../src/parsers/xlsx.ts';
test('Excel hücreleri: tarih, sayı, metin', async () => {
  const b = readFileSync(new URL('./ornek/hesap.xlsx', import.meta.url)), r = await readXlsx(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
  const i = r.findIndex((x) => x[0]?.text === 'Tarih');
  assert.deepEqual(r[i + 2].map((c) => c.num ?? c.text), ['02.12.2026', 12345, '1.250,00 TL FATURA', -500.25, 5499.75]);
  assert.equal(r[i + 1][2].text, 'MAAŞ & ÖDEME'); assert.equal(r[i + 3][2].text, 'MARKET <A>');
});
