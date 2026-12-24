import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, type Account, type State, type Tx, type PayslipRecord } from '../src/domain/types.ts';
import * as L from '../src/domain/ledger.ts';
import { priceChanges, products, monthTotal, guessCategory, findSimilar } from '../src/domain/insights.ts';
import { csvLines, parseStatement } from '../src/parsers/statement.ts';
import { toKurus } from '../src/parsers/number.ts';

const card: Account = { id: 'k', name: 'Kart', type: 'credit', startDate: '2026-12-01', opening: 0, cutDay: 16, dueDay: 26 };
const bank: Account = { id: 'b', name: 'Banka', type: 'bank', startDate: '2026-12-01', opening: 5_000_00 };
let n = 0;
const tx = (t: Partial<Tx>): Tx => ({ id: `t${n++}`, date: '2026-12-10', kind: 'expense', accountId: 'k', amount: 1000_00, title: 'X', source: 'manual', ...t });
const st = (p: Partial<State>): State => ({ ...emptyState(), accounts: [card, bank], ...p });

test('kesim ve son ödeme günleri', () => {
  assert.equal(L.cutFor(card, '2026-12-16'), '2026-12-16');
  assert.equal(L.cutFor(card, '2026-12-17'), '2027-01-16');
  assert.equal(L.dueFor(card, '2026-12-16'), '2026-12-26');
  const c31 = { ...card, cutDay: 31, dueDay: 10 };
  assert.equal(L.cutFor(c31, '2027-02-05'), '2027-02-28');
  assert.equal(L.shiftCut(c31, '2027-02-28', 1), '2027-03-31');
  assert.equal(L.dueFor(c31, '2027-02-28'), '2027-03-10');
});
test('taksit toplamı kuruş kaybetmez', () => {
  assert.deepEqual(L.splitAmount(100_00, 3), [3334, 3333, 3333]);
});
test('2/6 ve 3/6 satırları aynı alışveriş olunca taksit ikiye katlanmaz', () => {
  // Uygulamada bir alışveriş tek kayıttır: 6 x 1000, ilk kesimi kasım
  const s = st({ txs: [tx({ amount: 6000_00, installments: 6, firstCut: '2026-11-16' })] });
  const p = L.projection(s, '2026-12-20');
  assert.deepEqual(p.map((m) => m.installment), [1000_00, 1000_00, 1000_00, 1000_00, 0, 0]);
});
test('kasım ekstresi ödendi, yeni ekstre borcu görünür', () => {
  const s = st({ accounts: [{ ...card, openingStatement: 3000_00 }, bank], txs: [
    tx({ kind: 'transfer', accountId: 'b', toAccountId: 'k', amount: 3000_00, date: '2026-12-02' }), tx({ amount: 8000_00, date: '2026-12-10' })] });
  const d = L.dues(s, '2026-12-20').filter((x) => !x.done);
  assert.equal(d.length, 1); assert.equal(d[0].amount, 8000_00); assert.equal(d[0].date, '2026-12-26'); assert.equal(d[0].estimated, false);
});
test('açılıştan önceki harcama açılış borcuna ikinci kez eklenmez', () => {
  const s = st({ accounts: [{ ...card, startDate: '2026-12-20', openingStatement: 900_00, openingPeriod: 50_00 }], txs: [tx({ date: '2026-12-10' }), tx({ date: '2026-12-18' }), tx({ date: '2026-12-21', amount: 25_00 })] });
  const list = L.statements(s, s.accounts[0], '2026-12-22');
  assert.deepEqual(list.map((x) => [x.cut, x.amount]), [['2026-12-16', 900_00], ['2027-01-16', 75_00]]);
});
test('iade borcu düşürür, fazla iade sonraki döneme aktarılır', () => {
  const s = st({ txs: [tx({ amount: 100_00 }), tx({ kind: 'refund', amount: 150_00 }), tx({ amount: 80_00, date: '2026-12-20' })] });
  assert.deepEqual(L.statements(s, card, '2026-12-22').map((x) => x.remaining), [0, 0, 30_00]);
});
test('işlem silinince bakiye kendiliğinden döner', () => {
  const t = tx({ accountId: 'b', amount: 200_00 });
  assert.equal(L.balance(st({ txs: [t] }), bank, '2026-12-22'), 4800_00);
  assert.equal(L.balance(st({ txs: [] }), bank, '2026-12-22'), 5000_00);
});
const slip: PayslipRecord = { period: '2026-11', calcDate: '2026-11-27', baseNet: 100, overtimeHours: 5, overtimeNet: 500_00, extras: [{ name: 'Yurtiçi Harcırah', net: 700_00 }, { name: 'Yol Parası', net: 100_00 }], deductions: [{ name: 'Yemek Yardımı(Kart)', net: 900_00 }], legalDeductions: 0, netPaid: 5200_00, verified: true };
test('ay sonu tahmini: düzenli gelir eklenir, kartla ödenen sabit gider iki kez düşmez', () => {
  const s = st({ payslips: [slip], txs: [tx({ amount: 1000_00 })], fixed: [
    { id: 'f1', name: 'Kira', amount: 2000_00, day: 25, accountId: 'b', category: 'Kira ve aidat', context: 'Ev', startDate: '2026-12-01' },
    { id: 'f2', name: 'Abonelik', amount: 100_00, day: 28, accountId: 'k', category: 'Abonelik', context: 'Ev', startDate: '2026-12-01' }] });
  const f = L.forecast(s, '2026-12-22');
  assert.equal(f.income, 4000_00); assert.equal(f.due, 3000_00); assert.equal(f.left, 6000_00);
  assert.equal(f.days.length, 10); assert.equal(f.days.at(-1)!.balance, f.left);
  assert.equal(L.mealAmount(slip), 900_00);
  // Ödedim: kalan para değişmez
  const paid = { ...s, txs: [...s.txs, tx({ kind: 'transfer', accountId: 'b', toAccountId: 'k', amount: 1000_00, date: '2026-12-22', statement: 'k|2026-12-16' })] };
  assert.equal(L.forecast(paid, '2026-12-22').left, f.left);
  assert.equal(L.dues(paid, '2026-12-22').find((d) => d.kind === 'card')!.done, true);
});
test('ödeme günü geçtiyse maaş eklenmez, bordro istenir', () => {
  const f = L.forecast(st({ payslips: [slip] }), '2026-12-29');
  assert.equal(f.income, 0); assert.deepEqual(f.missingPay.map((m) => m.period), ['2026-12']);
});
test('gecikmiş sabit ödeme listede kalır', () => {
  const s = st({ accounts: [{ ...bank, startDate: '2026-11-01' }], fixed: [{ id: 'f', name: 'Su', amount: 1, day: 20, accountId: 'b', category: 'Faturalar', context: 'Ev', startDate: '2026-11-01' }] });
  assert.deepEqual(L.dues(s, '2026-12-05').map((d) => d.date), ['2026-11-20', '2026-12-20']);
});
test('ürün ve fiyat takibi', () => {
  const s = st({ txs: [
    tx({ date: '2026-10-01', title: 'A', items: [{ name: 'Süt', qty: 2, unit: 'lt', total: 100_00 }, { name: 'Peynir', qty: 0.5, unit: 'kg', total: 200_00 }] }),
    tx({ date: '2026-12-01', title: 'B', items: [{ name: 'SÜT', qty: 1, unit: 'lt', total: 60_00 }] })] });
  assert.deepEqual(products(s).map((p) => [p.name, p.total, p.qty]), [['Peynir', 200_00, 0.5], ['Süt', 160_00, 3]]);
  const c = priceChanges(s); assert.equal(c.items.length, 1); assert.equal(Math.round(c.index!), 20);
});
test('harcama toplamında kart ödemesi sayılmaz, iade düşer', () => {
  const s = st({ txs: [tx({ amount: 500_00 }), tx({ kind: 'refund', amount: 100_00 }), tx({ kind: 'transfer', accountId: 'b', toAccountId: 'k' })] });
  assert.equal(monthTotal(s, '2026-12'), 400_00);
  assert.equal(guessCategory(s, 'MİGROS TİC. A.Ş.'), 'Market'); assert.equal(guessCategory(s, 'BİM BİRLEŞİK'), 'Market');
  assert.equal(findSimilar(s, { kind: 'expense', accountId: 'k', amount: 500_00, date: '2026-12-12' })?.amount, 500_00);
});
test('kart ekstresi satırları', () => {
  const r = parseStatement(['Hesap Kesim Tarihi 16.12.2026', '03.12.2026 MIGROS ISTANBUL 1.250,00', '04/12/2026 TEKNOSA 2/6 1.000,00 TL', '05.12.2026 IADE LCW 200,00-', '06.12.2026 ÖDEMENİZ İÇİN TEŞEKKÜR EDERİZ 3.000,00+', '7 Aralık 2026 KAHVE 85,50', '08.12.2026 bilgi satırı'], 'credit');
  assert.deepEqual(r.rows.map((x) => [x.date, x.kind, x.amount]), [['2026-12-03', 'expense', 1250_00], ['2026-12-04', 'expense', 1000_00], ['2026-12-05', 'refund', 200_00], ['2026-12-06', 'payment', 3000_00], ['2026-12-07', 'expense', 85_50]]);
  assert.deepEqual(r.rows[1].installment, { no: 2, total: 6 }); assert.equal(r.rows[1].title, 'TEKNOSA'); assert.equal(r.skipped.length, 1);
});
test('hesap hareketlerinde bakiye zinciri yönü belirler', () => {
  const r = parseStatement(csvLines('Tarih;Açıklama;Tutar;Bakiye\n01.12.2026;MAAŞ;5.000,00;6.000,00\n02.12.2026;FATURA;-500,00;5.500,00\n03.12.2026;"MARKET; ALIŞ";250,00;5.250,00'), 'bank');
  assert.equal(r.chainOk, true); assert.deepEqual(r.rows.map((x) => [x.kind, x.amount]), [['income', 5000_00], ['expense', 500_00], ['expense', 250_00]]);
});
test('sayı biçimleri', () => { for (const [a, b] of [['1.250', 125000], ['1.250,00', 125000], ['9607.5', 960750], ['x', null]] as const) assert.equal(toKurus(a), b); });
