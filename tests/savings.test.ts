import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, type State } from '../src/domain/types.ts';
import { holdingValue, savingsTotal, toQty } from '../src/domain/savings.ts';
import { mergeStates, salvage, validState } from '../src/domain/validate.ts';
const base = (): State => ({ ...emptyState(), holdings: [{ id: 'g', name: 'Bilezik', kind: 'gram', qty: 12.5 }, { id: 'd', name: 'Dolar', kind: 'usd', qty: 300 }, { id: 'n', name: 'Nakit', kind: 'tl', qty: 1500.5 }], rates: { gram: { price: 300_000, date: '2031-06-01' } } });
test('gram altın kuruş kurundan, TL nakit olduğu gibi', () => {
  const s = base(); assert.equal(holdingValue(s, s.holdings![0]), 3_750_000); assert.equal(holdingValue(s, s.holdings![2]), 150_050);
});
test('kuru girilmeyen kalem toplamda sayılmaz ama bildirilir', () => {
  const r = savingsTotal(base()); assert.equal(r.total, 3_900_050); assert.equal(r.missing, 1);
});
test('Türkçe sayı biçimleri ve geçersiz miktar', () => {
  assert.equal(toQty('12,5'), 12.5); assert.equal(toQty('1.250,5'), 1250.5); assert.equal(toQty('3'), 3); assert.equal(toQty('0'), null); assert.equal(toQty('abc'), null); assert.equal(toQty(''), null);
});
test('geçersiz birikim satırı kayıtları götürmez, geçerli olanlar kalır', () => {
  const s = base(); const bad = { ...s, holdings: [...s.holdings!, { id: 'x', name: 'Bozuk', kind: 'bitcoin', qty: 1 }] } as any;
  assert.equal(validState(bad), false); const r = salvage(bad)!; assert.equal(r.state.holdings, undefined);
  assert.ok(validState(JSON.parse(JSON.stringify(s))));
  assert.equal(validState({ ...s, rates: { gram: { price: 0, date: '2031-06-01' } } }), false);
});
test('iki cihaz birleşince birikim ve kurlar kaybolmaz', () => {
  const a = base(), b: State = { ...emptyState(), holdings: [{ id: 'e', name: 'Euro', kind: 'eur', qty: 50 }], rates: { eur: { price: 4_000_00, date: '2031-06-02' } } };
  const m = mergeStates(a, b); assert.equal(m.holdings!.length, 4); assert.equal(m.rates!.eur!.price, 4_000_00); assert.equal(m.rates!.gram!.price, 300_000);
  assert.ok(validState(JSON.parse(JSON.stringify(m))));
});
