import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, type State, type Tx } from '../src/domain/types.ts';
import * as C from '../src/domain/coach.ts';
import { validState, mergeStates } from '../src/domain/validate.ts';
import { demoState } from '../src/domain/demo.ts';
import { forecast } from '../src/domain/ledger.ts';
import { applyPayslip } from '../src/domain/importer.ts';
const T = '2026-12-20', S0 = '2026-08-01'; let n = 0;
const tx = (p: Partial<Tx>): Tx => ({ id: `t${n++}`, date: '2026-12-10', kind: 'expense', accountId: 'k', amount: 100_00, title: 'Market A', category: 'Market', source: 'manual', ...p });
const st = (p: Partial<State>): State => ({ ...emptyState(), accounts: [{ id: 'b', name: 'Banka', type: 'bank', startDate: S0, opening: 10_000_00 }, { id: 'k', name: 'Kart', type: 'credit', startDate: S0, opening: 0, cutDay: 16, dueDay: 26 }], settings: { mainAccountId: 'b' }, ...p });
test('düzenli çekilen abonelik bulunur, değişken market bulunmaz', () => {
  const s = st({ txs: ['2026-10-03', '2026-11-03', '2026-12-04'].flatMap((date, i) => [tx({ date, title: 'NETFLIX', category: 'Abonelik', amount: 250_00 + i * 1000 }), tx({ date, title: 'MİGROS', amount: (i + 1) * 300_00 })]) });
  assert.deepEqual(C.recurring(s, T).map((r) => [r.title, r.amount]), [['NETFLIX', 270_00]]);
});
test('bütçe ve hız', () => { const b = C.budgets(st({ budgets: { Market: 150_00 }, txs: [tx({})] }), '2026-12', T)[0]; assert.deepEqual([b.spent, b.pace], [100_00, 155_00]); });
test('alırsam: kayıt değişmez, taksitler doğru aylara düşer', () => {
  const s = st({}), before = JSON.stringify(s), w = C.whatIf(s, s.accounts[1], 1200_00, 3, T); assert.equal(JSON.stringify(s), before);
  assert.equal(w.firstDue, '2027-01-26'); assert.deepEqual(w.after.slice(0, 4).map((m) => m.installment), [400_00, 400_00, 400_00, 0]); assert.equal(w.left, w.leftBefore);
  assert.equal(C.whatIf(s, s.accounts[0], 500_00, 1, T).left, w.leftBefore - 500_00);
});
test('günlük pay hiçbir günü eksiye düşürmez', () => { const s = st({ fixed: [{ id: 'f', name: 'Kira', amount: 9_000_00, day: 28, accountId: 'b', category: 'Kira ve aidat', context: 'Ev', startDate: '2026-12-01' }] }), d = C.dailyAllowance(s, T)!; forecast(s, T).days.forEach((x, i) => assert.ok(x.balance - d.perDay * (i + 1) >= 0)); });
test('sepet eksik ürünü söyler', () => { const it = (name: string, total: number) => ({ name, qty: 1, unit: 'adet' as const, total }); const r = C.basket(st({ txs: [tx({ title: 'A', items: [it('Süt', 50_00), it('Çay', 90_00)] }), tx({ title: 'B', items: [it('Süt', 40_00)] })] }), ['sut|adet', 'cay|adet']); assert.deepEqual(r.map((x) => [x.store, x.total, x.missing]), [['A', 140_00, []], ['B', 40_00, ['Çay']]]); });
test('gelir-harcama: maaş bir kez sayılır, yattı kaydı da', () => {
  const p = { period: '2026-11', calcDate: '2026-11-27', baseNet: 0, overtimeHours: 0, overtimeNet: 0, extras: [], deductions: [], legalDeductions: 0, netPaid: 5000_00, verified: true };
  assert.equal(C.monthFlows(applyPayslip(st({}), p), T).find((m) => m.month === '2026-11')!.income, 5000_00);
  assert.equal(C.monthFlows(st({ txs: [tx({ kind: 'income', accountId: 'b', payslip: '2026-12', amount: 7_00, date: '2026-12-20' })] }), T).at(-1)!.income, 7_00);
});
test('örnek veri ve yedek denetimi', () => {
  const d = demoState(T); assert.ok(validState(JSON.parse(JSON.stringify(d)))); assert.ok(C.tips(d, T, String).length <= 4);
  for (const bad of [{ ...d, fixed: [null] }, { ...d, txs: [{ ...d.txs[0], installments: 1e9 }] }, { ...d, txs: [{ ...d.txs[0], date: '2026-02-31' }] }, [], null, { v: 1 }]) assert.equal(validState(bad), false);
  assert.equal(mergeStates(d, d).txs.length, d.txs.length);
});
// 22 Aralık sürümünün kaydettiği biçim
test('önceki sürümün kayıtları açılır', () => assert.ok(validState({ v: 1, accounts: [{ id: 'a', name: 'Ziraat', type: 'credit', startDate: '2026-12-22', opening: 0, cutDay: 16, dueDay: 26, openingStatement: 0, openingPeriod: 0 }], txs: [{ id: 't', date: '2026-12-22', kind: 'income', accountId: 'a', amount: 5, title: 'x', installments: 1, source: 'manual' }], fixed: [], payslips: [], rules: { x: 'Market' }, settings: { theme: 'dark' } })));
