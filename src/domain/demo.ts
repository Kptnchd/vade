import { emptyState, type State, type Tx } from './types.ts';
import { addMonths, dateIn, monthOf } from './dates.ts';
import { applyPayslip, uid } from './importer.ts';
/** Uygulamayı boşken tanıtmak için uydurma veriler. */
export function demoState(today: string): State {
  const m = monthOf(today), ago = (n: number, d: number) => dateIn(addMonths(m, -n), d), start = ago(3, 1);
  let s: State = { ...emptyState(), demo: true, settings: { mainAccountId: 'b', mealAccountId: 'y' }, accounts: [
    { id: 'b', name: 'Örnek banka', type: 'bank', startDate: start, opening: 24_000_00 }, { id: 'k', name: 'Örnek kredi kartı', type: 'credit', startDate: start, opening: 0, cutDay: 16, dueDay: 26, openingStatement: 0, openingPeriod: 0 }, { id: 'y', name: 'Örnek yemek kartı', type: 'prepaid', startDate: start, opening: 1_200_00 }],
    cars: [{ id: 'a1', name: 'Örnek araç', mtv: true, dates: { inspection: dateIn(addMonths(m, 1), 10), traffic: dateIn(addMonths(m, 5), 3) }, service: { km: 10_000, months: 12, lastDate: ago(8, 15), lastKm: 41_000 } }],
    fixed: [{ id: 'f1', name: 'Kira', amount: 18_000_00, day: 5, accountId: 'b', category: 'Kira ve aidat', context: 'Ev', startDate: start }, { id: 'f2', name: 'İnternet', amount: 649_00, day: 28, accountId: 'b', category: 'Faturalar', context: 'Ev', startDate: start }] };
  const t = (date: string, accountId: string, amount: number, title: string, category: string, p: Partial<Tx> = {}): Tx => ({ id: uid(), date, kind: 'expense', accountId, amount, title, category, context: 'Ev', source: 'manual', ...p });
  for (let i = 3; i >= 0; i--) {
    const z = 3 - i, milk = 5600 + z * 300, cheese = 39000 + z * 1500, oil = 57000 - z * 500;
    s.txs.push(t(ago(i, 8), 'k', milk * 6 + cheese + oil, z % 2 ? 'Köşe Market' : 'Mahalle Gross', 'Market', { items: [{ name: 'Süt', qty: 6, unit: 'lt', total: milk * 6 }, { name: 'Beyaz peynir', qty: 1, unit: 'kg', total: cheese }, { name: 'Zeytinyağı', qty: 1, unit: 'lt', total: oil }] }),
      t(ago(i, 12), 'k', 2_150_00, 'Akaryakıt', 'Ulaşım', { context: 'Kişisel', car: { id: 'a1', kind: 'Yakıt', km: 48_000 + z * 640, litres: 38 + z, full: true } }), t(ago(i, 14), 'y', 780_00, 'Lokanta', 'Yeme içme', { context: 'Kişisel' }));
    if (!i) s.txs.push(t(ago(0, 5), 'b', 18_000_00, 'Kira', 'Kira ve aidat', { fixed: { id: 'f1', month: m }, source: 'fixed' }));
    if (i) { s.txs.push(t(ago(i, 5), 'b', 18_000_00, 'Kira', 'Kira ve aidat', { fixed: { id: 'f1', month: addMonths(m, -i) }, source: 'fixed' }), t(ago(i, 28), 'b', 649_00, 'İnternet', 'Faturalar', { fixed: { id: 'f2', month: addMonths(m, -i) }, source: 'fixed' }));
      s = applyPayslip(s, { period: addMonths(m, -i), calcDate: ago(i, 27), baseNet: 40_000_00, overtimeHours: i === 2 ? 12 : 0, overtimeNet: i === 2 ? 3_200_00 : 0, extras: [{ name: 'Yol Parası', net: 2_500_00 }, { name: 'Yemek Yardımı(Kart)', net: 6_000_00 }, ...(i === 1 ? [{ name: 'Yurtiçi Harcırah', net: 4_000_00 }] : [])], deductions: [{ name: 'Yemek Yardımı(Kart)', net: 6_000_00 }], legalDeductions: 14_000_00, netPaid: 42_500_00 + (i === 2 ? 3_200_00 : 0) + (i === 1 ? 4_000_00 : 0), verified: true }); }
  }
  s.txs.push(t(ago(1, 10), 'k', 12_000_00, 'Beyaz eşya', 'Ev ve eşya', { installments: 6 }));
  s.txs.push({ id: uid(), date: ago(1, 25), kind: 'transfer', accountId: 'b', toAccountId: 'k', amount: 13_000_00, title: 'Kart ödemesi', source: 'manual' });
  s.txs = s.txs.filter((x) => x.date <= today); return s;
}
