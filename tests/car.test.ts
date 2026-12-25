import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, type State, type Tx } from '../src/domain/types.ts';
import { carDues, carFor, carSuggestions, carTips, carTotal, consumption, costPerKm, guessCarKind, kmConflict, readings, removeCar } from '../src/domain/car.ts';
import { mergeStates, salvage, validState } from '../src/domain/validate.ts';
import { applyPlan, planImport } from '../src/domain/importer.ts';
import { parseStatement } from '../src/parsers/statement.ts';
let n = 0;
const T = '2031-06-20', tx = (date: string, amount: number, car?: Tx['car'], p: Partial<Tx> = {}): Tx => ({ id: `t${n++}`, date, kind: 'expense', accountId: 'b', amount, title: 'Akaryakıt', source: 'manual', ...(car ? { car } : {}), ...p });
const st = (txs: Tx[], c = {}): State => ({ ...emptyState(), accounts: [{ id: 'b', name: 'Banka', type: 'bank', startDate: '2031-01-01', opening: 0 }], cars: [{ id: 'a', name: 'Araba', ...c }], txs });
const fuel = (date: string, km?: number, litres?: number, full = true) => tx(date, 1000_00, { id: 'a', kind: 'Yakıt', km, litres, full });
test('tüketim doludan doluya, ara dolum dahil', () => {
  const s = st([fuel('2031-03-01', 10_000, 40), fuel('2031-03-10', undefined, 10, false), fuel('2031-03-20', 10_500, 25), fuel('2031-04-10', 11_000, 30)]);
  const u = consumption(s, s.cars![0]); assert.equal(u.km, 1000); assert.equal(u.avg, 6.5); assert.equal(u.last, 6);
});
test('litresi bilinmeyen dolum olan aralık hesaba katılmaz', () => {
  const s = st([fuel('2031-03-01', 10_000, 40), fuel('2031-03-10', undefined, undefined, false), fuel('2031-03-20', 10_500, 25), fuel('2031-04-10', 11_000, 30)]);
  assert.deepEqual(consumption(s, s.cars![0]), { avg: 6, last: 6, km: 500 });
  assert.equal(consumption(st([fuel('2031-03-01', 10_000, 40)]), s.cars![0]).avg, undefined);
});
test('km başına masraf ilk gündeki yakıtı saymaz, iadeyi düşer', () => {
  const s = st([fuel('2031-03-01', 10_000), tx('2031-03-05', 500_00, { id: 'a', kind: 'Bakım' }), tx('2031-03-06', 100_00, { id: 'a', kind: 'Bakım' }, { kind: 'refund' }), fuel('2031-03-20', 11_000)]);
  assert.deepEqual(costPerKm(s, s.cars![0]), { km: 1000, perKm: 140 }); assert.equal(costPerKm(s, { ...s.cars![0], service: { lastDate: '2030-06-01', lastKm: 2_000 } })!.km, 1000); assert.equal(carTotal(s, 'a', '2031-03-01', '2031-03-31'), 2400_00);
});
test('bakım km ve tarihe göre, yolu tahmin ederek', () => {
  const s = st([tx('2031-01-10', 1, { id: 'a', kind: 'Bakım', km: 20_000 })], { service: { km: 10_000, months: 12 }, readings: [{ date: '2031-05-21', km: 26_550 }] });
  const d = carDues(s, s.cars![0], T)[0]; assert.equal(d.date, '2032-01-10'); assert.equal(d.kmLeft, 3450 - 1500); assert.equal(d.estimated, true);
});
test('MTV ödenince sıradaki taksit, muayene geçince uyarı', () => {
  const s = st([], { mtv: true, dates: { inspection: '2031-06-10' } }); assert.equal(carDues(s, s.cars![0], T)[1].date, '2031-07-31');
  const p = st([tx('2031-07-02', 1, { id: 'a', kind: 'Vergi' })], { mtv: true }); assert.equal(carDues(p, p.cars![0], '2031-07-05')[0].date, '2032-01-31');
  const t = carTips(s, T); assert.equal(t.length, 1); assert.equal(t[0].tone, 'warn'); assert.match(t[0].text, /10 gün geçti/);
});
test('işyeri adından tür; market ve taksi araca yazılmaz', () => {
  for (const [a, k] of [['OPET ÖRNEK', 'Yakıt'], ['ÖRNEK PETROL', 'Yakıt'], ['ÖRNEK OTO LASTİK', 'Lastik'], ['HGS YÜKLEME', 'Otopark ve geçiş'], ['TÜVTÜRK', 'Muayene'], ['X KASKO', 'Sigorta'], ['TAKSİ', undefined], ['MİGROS', undefined], ['PLASTİK DÜNYASI', undefined]] as const) assert.equal(guessCarKind(a), k, a);
});
test('öneri: bağlanan ve elenen çıkmaz; fişteki litre okunur', () => {
  const a = tx('2031-06-01', 5, undefined, { title: 'SHELL' }), b = tx('2031-06-02', 5, undefined, { title: 'SHELL' }), s = { ...st([a, b, fuel('2031-06-03')]), carSkip: [b.id] };
  assert.deepEqual(carSuggestions(s, T).map((x) => x.tx.id), [a.id]);
  assert.deepEqual(carFor(s, { title: 'ÖRNEK', items: [{ name: 'Motorin', qty: 40.5, unit: 'lt', total: 1 }] }), { id: 'a', kind: 'Yakıt', litres: 40.5 });
  assert.equal(carFor(s, { title: 'MARKET', items: [{ name: 'Süt', qty: 2, unit: 'lt', total: 1 }] }), undefined);
});
test('elle girilen yakıt ekstreden gelince tek kayıt kalır, km kaybolmaz', () => {
  const s = st([{ ...fuel('2031-06-01', 10_000, 40), amount: 1500_00 }]), r = applyPlan(s, planImport(s, s.accounts[0], parseStatement(['02.06.2031 OPET ÖRNEK -1.500,00'], 'bank')));
  assert.equal(r.txs.length, 1); assert.equal(r.txs[0].car!.km, 10_000);
});
test('çelişen kilometre, silme, doğrulama ve birleştirme', () => {
  const s = st([fuel('2031-03-01', 10_000)]); assert.ok(kmConflict(readings(s, s.cars![0]), '2031-04-01', 9_000)); assert.equal(kmConflict(readings(s, s.cars![0]), '2031-04-01', 11_000), undefined);
  const r = removeCar(s, 'a'); assert.equal(r.txs.length, 1); assert.equal(r.txs[0].car, undefined); assert.ok(validState(r));
  assert.ok(validState(JSON.parse(JSON.stringify(s)))); assert.equal(validState({ ...s, cars: [{ id: 'a' }] }), false); assert.equal(salvage({ ...s, cars: 'x' })!.state.txs.length, 1);
  const m = mergeStates(s, { ...st([fuel('2031-04-01', 10_600)]), cars: [{ id: 'z', name: 'araba' }], txs: [{ ...fuel('2031-04-01', 10_600), car: { id: 'z', kind: 'Yakıt', km: 10_600 } }] });
  assert.equal(m.cars!.length, 1); assert.ok(m.txs.every((t) => t.car!.id === 'a')); assert.ok(validState(m));
});
