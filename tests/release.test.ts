import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, type State } from '../src/domain/types.ts';
import { applyPayslip, applyPlan, dropPayslip, planImport, relink } from '../src/domain/importer.ts';
import { parseStatement } from '../src/parsers/statement.ts';
import { mergeStates, salvage, validState } from '../src/domain/validate.ts';
import { balance, forecast } from '../src/domain/ledger.ts';
import { checklist, monthFlows } from '../src/domain/coach.ts';
const p = { period: '2026-11', calcDate: '2026-11-27', baseNet: 0, overtimeHours: 0, overtimeNet: 0, extras: [], deductions: [], legalDeductions: 0, netPaid: 40_000_00, verified: true };
const base = (k = ''): State => ({ ...emptyState(), settings: { mainAccountId: `b${k}` }, accounts: [{ id: `b${k}`, name: 'Ziraat banka', type: 'bank', startDate: '2026-11-01', opening: 50_000_00 }, { id: `v${k}`, name: 'QNB sanal', type: 'credit', startDate: '2026-11-01', opening: 0, cutDay: 16, dueDay: 26 }] });
const load = (s: State, l: string[]) => applyPlan(s, planImport(s, s.accounts[0], parseStatement(l, 'bank'))), bal = (s: State) => balance(s, s.accounts[0], '2026-12-24');
const flow = (s: State) => monthFlows(s, '2026-12-24').find((m) => m.month === '2026-11')!.income;
test('bozuk tek satır bütün kayıtları götürmez', () => {
  const s = load(base(), ['05.12.2026 MIGROS -500,00']), bad = { ...s, txs: [...s.txs, { ...s.txs[0], id: 'q', date: '20262-12-24' }] };
  assert.equal(validState(bad), false); const r = salvage(bad)!; assert.equal(r.dropped, 1); assert.deepEqual(r.state.txs, s.txs); assert.equal(salvage('x'), null);
});
test('bordro hesaptan önce yüklenirse maaş hesap eklenince yatar', () => {
  const s = relink({ ...applyPayslip(emptyState(), p), accounts: base().accounts, settings: { mainAccountId: 'b' } }); assert.equal(bal(s), 90_000_00); assert.equal(relink(s).txs.length, 1);
});
test('ekstre ve bordro hangi sırada gelirse gelsin gelir bir kez', () => {
  const row = ['27.11.2026 MAAŞ +40.000,00'], a = applyPayslip(load(base(), row), p), b = load(applyPayslip(base(), p), row);
  for (const s of [a, b, applyPayslip(a, p)]) { assert.equal(flow(s), 40_000_00); assert.equal(bal(s), 90_000_00); }
  assert.equal(bal(dropPayslip(a, '2026-11')), 90_000_00); // banka satırı kalır
});
test('iki cihazda aynı ekstre: birleştirince iki kez sayılmaz, gerçek eş alışveriş kalır', () => {
  const rows = ['05.12.2026 KİRA -18.000,00', '06.12.2026 MIGROS -500,00', '06.12.2026 MIGROS -500,00'], a = load(base(), rows), b = load(base('2'), [...rows, '07.12.2026 ECZANE -100,00']), m = mergeStates(a, b);
  assert.equal(m.accounts.length, 2); assert.equal(m.txs.length, 4); assert.equal(bal(m), 30_900_00); assert.ok(validState(JSON.parse(JSON.stringify(m)))); assert.equal(mergeStates(m, b).txs.length, 4);
  const x = applyPayslip(load(base(), ['27.11.2026 MAAŞ +40.000,00']), p); assert.equal(bal(mergeStates(x, applyPayslip(base('2'), p))), 90_000_00);
  assert.equal(mergeStates({ ...a, demo: true }, b).demo, undefined);
});
test('Ödedim tutarı ekstredekiyle düzeltilir', () => {
  const s: State = { ...base(), fixed: [{ id: 'f', name: 'Elektrik', amount: 500_00, day: 10, accountId: 'b', category: 'Faturalar', context: 'Ev', startDate: '2026-12-01' }], txs: [{ id: 't', date: '2026-12-10', kind: 'expense', accountId: 'b', amount: 500_00, title: 'Elektrik', fixed: { id: 'f', month: '2026-12' }, source: 'fixed' }] };
  assert.equal(bal(load(s, ['11.12.2026 ELEKTRİK FATURA -537,20'])), 49_462_80);
});
test('karta yapılan ödeme ekstre yüklendi sayılmaz; açılıştan önceki maaş eksik görünmez', () => {
  const s = load(base(), ['12.12.2026 QNB SANAL KREDİ KARTI ÖDEME -500,00']); assert.equal(checklist(s, '2026-12-24').find((d) => d.name === 'QNB sanal')!.done, false);
  const f = forecast(applyPayslip({ ...base(), accounts: [{ ...base().accounts[0], startDate: '2026-12-24' }] }, { ...p, period: '2026-08', calcDate: '2026-08-27' }), '2026-12-24'); assert.deepEqual(f.missingPay, []);
});
