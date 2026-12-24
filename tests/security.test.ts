/** Kötü niyetli dosyalar: kayıtları bozamaz, uygulamayı kilitleyemez. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { demoState } from '../src/domain/demo.ts';
import { salvage, validState } from '../src/domain/validate.ts';
import { products } from '../src/domain/insights.ts';
import { tips } from '../src/domain/coach.ts';
import { csvLines, parseStatement, toLines } from '../src/parsers/statement.ts';
import { parseReceipts } from '../src/parsers/receipt.ts';
import { readXlsx } from '../src/parsers/xlsx.ts';
const T = '2026-12-22', D = demoState(T);
const fast = async (name: string, f: () => unknown, ms = 1500) => { const t = performance.now(); try { await f(); } catch (e) { if ((e as any)?.code === 'ERR_ASSERTION') throw e; } const took = performance.now() - t; assert.ok(took < ms, `${name}: ${took.toFixed(0)} ms`); };

/** Tek dosyalık xlsx üretir; full ile başlıktaki boyut yanlış yazılabilir. */
function xlsx(files: Record<string, string | Buffer>, full?: number): ArrayBuffer {
  const parts: Buffer[] = [], dir: Buffer[] = []; let at = 0;
  for (const [name, x] of Object.entries(files)) {
    const raw = Buffer.from(x as string), z = deflateRawSync(raw), n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(full ?? raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, z); dir.push(c, n); at += 30 + n.length + z.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, d, e])).buffer;
}
const S = 'xl/worksheets/sheet1.xml', SH = 'xl/sharedStrings.xml';

test('bozuk alanlı yedek geçmez, sağlam kısmı kurtarılır', () => {
  assert.ok(validState(D));
  const tx = (p: object) => ({ ...D, txs: [{ ...D.txs[0], ...p }, ...D.txs.slice(1)] });
  const bad: any[] = [tx({ category: {} }), tx({ context: {} }), tx({ statement: 5 }), tx({ statement: 'x' }), tx({ date: ['2026-12-10'] }), tx({ toAccountId: {} }), tx({ payslip: [] }), tx({ amount: 9e15 }), tx({ fixed: { id: {}, month: '2026-01' } }), tx({ title: null }),
    { ...D, settings: { ...D.settings, lastBackup: 5 } }, { ...D, settings: { ...D.settings, dismissed: 5 } }, { ...D, settings: { ...D.settings, mainAccountId: {} } }, { ...D, rules: { a: {} } }, { ...D, budgets: { Market: {} } },
    { ...D, accounts: [...D.accounts, D.accounts[0]] }, { ...D, txs: [...D.txs, D.txs[0]] }, { ...D, payslips: [...D.payslips, D.payslips[0]] }, { ...D, accounts: [{ ...D.accounts[0], type: 'credit', cutDay: undefined }] }];
  for (const [i, b] of bad.entries()) { assert.equal(validState(b), false, `örnek ${i}`); const r = salvage(b)!; assert.ok(r && validState(r.state) && r.dropped >= 1, `kurtarma ${i}`); products(r.state); tips(r.state, T, String); }
  const p = salvage(JSON.parse(`{"v":1,"accounts":[],"txs":[],"fixed":[],"payslips":[],"settings":{},"rules":{"__proto__":{"x":1}},"budgets":{"__proto__":{"y":1}}}`))!;
  assert.ok(p); assert.equal(({} as any).x, undefined); assert.equal(({} as any).y, undefined);
});
test('aşırı uzun satırlar ekstre okuyucuyu kilitlemez', async () => {
  for (const [n, l] of Object.entries({ rakam: '1'.repeat(1e6), nokta: '1.'.repeat(5e5), virgul: '1,'.repeat(5e5), islem: `${'1.1'.repeat(3e5)} İşlemin`, bosluk: `1${' '.repeat(1e6)}x`, parantez: '('.repeat(1e6), taksit: 'taksit '.repeat(1e5), usd: 'USD 1'.repeat(2e5) }))
    for (const type of ['bank', 'credit'] as const) await fast(n, () => parseStatement([`01.12.2026 ${l}`, 'Tarih\tAçıklama\tTutar', `01.12.2026\t${l}\t${l}`], type));
  await fast('çok satır', () => parseStatement(Array(1e5).fill(`01.12.2026 ${'1.'.repeat(900)} MARKET 10,00`), 'credit'), 6000);
  await fast('csv', () => csvLines(`${'"'.repeat(1e6)}${';'.repeat(1e6)}`));
  await fast('pdf satırları', () => toLines(Array.from({ length: 1e5 }, (_, i) => ({ x: 0, y: i * 3, w: 1, str: 'a' }))));
});
test('uzun IBAN ve tutar içeren satır yine okunur', () => { const r = parseStatement(['01.12.2026 EFT TR330006100519786457841326 Ali 1.234.567,89'], 'bank'); assert.equal(r.rows[0].amount, 1_234_567_89); });
test('iç içe fiş verisi kilitlemez', async () => { for (const n of [2000, 12000]) { await fast('fiş', () => parseReceipts(`${'{"a":'.repeat(n)}x${'}'.repeat(n)}`, T)); await fast('fiş', () => parseReceipts('{"a" '.repeat(n) + '}'.repeat(n), T)); } });
test('zararlı Excel dosyaları sınırda durur', async () => {
  await assert.rejects(readXlsx(xlsx({ [S]: Buffer.alloc(120e6, 32) }, 10)), /çok büyük/);
  for (const t of ['<row', '<row>', '<row ', '<c>', '<row><c>', '<a:row']) await fast(t, () => readXlsx(xlsx({ [S]: t.repeat(5e5) })), 4000);
  for (const t of ['<si>', '<si><t>', '<si><rPh>', '<t']) await fast(t, () => readXlsx(xlsx({ [SH]: t.repeat(5e5), [S]: '<row><c t="s"><v>0</v></c></row>' })), 4000);
  await fast('uzun metin', () => readXlsx(xlsx({ [SH]: `<si><t>${'a '.repeat(1e6)}</t></si>`, [S]: '<row><c t="s"><v>0</v></c></row>'.repeat(1e4) })), 3000);
  await assert.rejects(readXlsx(xlsx({ [S]: '<row><c><v>1</v></c></row>'.repeat(310_000) })), /çok büyük/);
  const ok = await readXlsx(xlsx({ [SH]: '<si><t>Ma</t><rPh><t>X</t></rPh><r><t xml:space="preserve">rket &amp; </t></r><t/></si>', [S]: '<row r="1"/><row><c r="B1" t="s"><v>0</v></c><c><v>12.5</v></c><c/></row>' }));
  assert.deepEqual(ok, [[], [{ text: '' }, { text: 'Market &' }, { text: '12.5', num: 12.5 }, { text: '' }]]);
});
