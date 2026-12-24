import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, type State } from '../src/domain/types.ts';
import { applyPayslip, planImport } from '../src/domain/importer.ts';
import { parseStatement } from '../src/parsers/statement.ts';
import { projection, balance } from '../src/domain/ledger.ts';
const base = (): State => ({ ...emptyState(), settings: { mainAccountId: 'b' }, accounts: [
  { id: 'k', name: 'Ziraat kredi', type: 'credit', startDate: '2026-11-01', opening: 0, cutDay: 16, dueDay: 26 }, { id: 'b', name: 'Ziraat', type: 'bank', startDate: '2026-11-01', opening: 0 }] });
const load = (s: State, lines: string[]) => { const p = planImport(s, s.accounts[0], parseStatement(lines, 'credit')); return { p, s: { ...s, txs: [...s.txs, ...p.filter((x) => x.include).map((x) => x.tx)] } }; };
test('art arda iki ekstre: taksit tek kayıt, eski ekstre ikinci kez girmez', () => {
  const nov = ['10.11.2026 TEKNOSA 2/6 1.000,00', '11.11.2026 KAHVE 50,00', '11.11.2026 KAHVE 50,00'];
  const a = load(base(), nov); assert.equal(a.p.filter((x) => x.include).length, 3);
  const again = load(a.s, nov); assert.equal(again.p.filter((x) => x.include).length, 0);
  const dec = load(a.s, ['10.11.2026 TEKNOSA 3/6 1.000,00', '12.12.2026 MARKET 80,00']);
  assert.deepEqual(dec.p.map((x) => x.include), [false, true]);
  assert.deepEqual(projection(dec.s, '2026-12-20').map((m) => m.installment), [1000_00, 1000_00, 1000_00, 0, 0, 0]);
});
test('kart ödemesi iki ekstrede de görünse bir kez sayılır', () => {
  const a = load(base(), ['02.12.2026 ÖDEMENİZ İÇİN TEŞEKKÜRLER 700,00-']); assert.equal(a.p[0].tx.kind, 'transfer');
  const b = planImport(a.s, a.s.accounts[1], parseStatement(['01.12.2026 KREDİ KARTI ÖDEME -700,00'], 'bank'));
  assert.equal(b[0].tx.toAccountId, 'k'); assert.equal(b[0].include, false);
});
test('bordro iki kez yüklenince maaş bir kez yatar', () => {
  const p = { period: '2026-11', calcDate: '2026-11-27', baseNet: 1, overtimeHours: 0, overtimeNet: 0, extras: [], deductions: [], legalDeductions: 0, netPaid: 5000_00, verified: true };
  const s = applyPayslip(applyPayslip(base(), p), p);
  assert.equal(s.payslips.length, 1); assert.equal(balance(s, s.accounts[1], '2026-12-01'), 5000_00);
});
