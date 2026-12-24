import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReceipts, receiptDraft } from '../src/parsers/receipt.ts';
import { emptyState, type State } from '../src/domain/types.ts';
const T = '2026-12-22';
const one = '{"vade":"fis","fisler":[{"magaza":"Örnek Market","tarih":"2026-12-08","toplam":120.5,"indirim":10,"odeme":"Setcard","kategori":"Market","urunler":[["Süt",2,"lt",90.5],["Peynir",600,"gr","40,00"]]}]}';
test('sohbet metninin içinden okur', () => {
  const [r] = parseReceipts('İşte fişin:\n```json\n' + one + '\n```\nToplam tutuyor.', T);
  assert.deepEqual([r.total, r.diff, r.date, r.items[1]], [12050, 0, '2026-12-08', { name: 'Peynir', qty: 0.6, unit: 'kg', total: 4000 }]);
  assert.equal(parseReceipts(one.replace(/"/g, '”'), T).length, 1); assert.equal(parseReceipts(one + '\n' + one, T).length, 2);
});
test('hatalı veri açık mesajla durur', () => {
  assert.throws(() => parseReceipts('merhaba', T), /fiş verisi yok/); assert.throws(() => parseReceipts(one.slice(0, 90), T), /yarım/);
  assert.throws(() => parseReceipts(one.replace('90.5]', '"abc"]'), T), /1\. ürün/);
  assert.equal(parseReceipts(one.replace('2026-12-08', '2027-12-08'), T)[0].date, '');
  assert.equal(parseReceipts(one.replace('120.5', '125.5'), T)[0].diff, -500);
});
test('ekstredeki aynı harcamayla ve doğru kartla eşleşir', () => {
  const s: State = { ...emptyState(), accounts: [{ id: 'k', name: 'QNB kredi', type: 'credit', startDate: '2026-01-01', opening: 0 }, { id: 'y', name: 'Setcard', type: 'prepaid', startDate: '2026-01-01', opening: 0 }] };
  const [r] = parseReceipts(one, T); assert.equal(receiptDraft(s, r, T, 'x').tx.accountId, 'y');
  s.txs = [{ id: 'e', date: '2026-12-09', kind: 'expense', accountId: 'k', amount: 12050, title: 'ORNEK MKT', source: 'statement' }];
  const d = receiptDraft(s, r, T, 'x'); assert.equal(d.match?.id, 'e'); assert.equal(d.tx.accountId, 'k');
});
