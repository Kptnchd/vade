/** Tohumlu rastgele durumlar + ledger.ts'ten bağımsız başvuru modeli. SEED ve N ortam değişkeniyle değişir. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, type Account, type State, type Tx, type PayslipRecord, type Fixed } from '../src/domain/types.ts';
import * as L from '../src/domain/ledger.ts';
import { monthTotal, groupSpending, priceChanges, products } from '../src/domain/insights.ts';
import { applyPayslip, planImport, removeAccount } from '../src/domain/importer.ts';
import { parseStatement } from '../src/parsers/statement.ts';

const SEED = Number(process.env.SEED ?? 1), N = Number(process.env.N ?? 4000);
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---- Başvuru modeli: tarihler gün numarası, aylar tam sayı ---- */
const D = (s: string) => Date.parse(`${s}T00:00:00Z`) / 864e5;
const S = (d: number) => new Date(d * 864e5).toISOString().slice(0, 10);
const M = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
const dim = (m: number) => new Date(Date.UTC(Math.floor(m / 12), (m % 12) + 1, 0)).getUTCDate();
const dm = (m: number, d: number) => Date.UTC(Math.floor(m / 12), m % 12, Math.min(d, dim(m))) / 864e5;
/** Kesim ay numarasıyla anahtarlanan borçlar */
function refCard(s: State, a: Account) {
  const cutM = (date: string) => { const m = M(date); return D(date) <= dm(m, a.cutDay!) ? m : m + 1; };
  const c0 = cutM(a.startDate), o = D(a.startDate) === dm(c0, a.cutDay!) ? c0 + 1 : c0, owe = new Map<number, number>([[o - 1, a.openingStatement ?? 0], [o, a.openingPeriod ?? 0]]);
  let paid = 0;
  for (const t of s.txs) {
    if (t.toAccountId === a.id && t.kind === 'transfer' && t.date >= a.startDate) paid += t.amount;
    if (t.accountId !== a.id || t.kind === 'transfer' || t.kind === 'income') continue;
    const n = t.kind === 'expense' ? t.installments ?? 1 : 1, f = t.firstCut ? M(t.firstCut) : t.date >= a.startDate ? Math.max(o, cutM(t.date)) : cutM(t.date);
    const each = Math.floor(t.amount / n);
    for (let i = 0; i < n; i++) {
      const v = (i ? each : t.amount - each * (n - 1)) * (t.kind === 'refund' ? -1 : 1), c = f + i;
      if (c < o || (c === o && t.date < a.startDate)) continue; // açılış tutarlarının içinde
      owe.set(c, (owe.get(c) ?? 0) + v);
    }
  }
  return { owe, paid };
}
const DAYS = [1, 5, 10, 15, 16, 20, 25, 26, 28, 29, 30, 31];
function randomState(r: () => number) {
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1)), pick = <T,>(x: T[]) => x[int(0, x.length - 1)], amt = () => pick([1, 7, 99, int(1, 500_00), int(1, 40_000_00)]);
  const base = D(pick(['2026-12-31', '2027-02-28', '2028-02-29', '2026-10-15', '2027-01-01', '2028-01-31'])) + int(-20, 20);
  let today = S(base);
  const start = () => S(base - pick([0, 1, 30, 60, int(0, 200)]));
  const accounts: Account[] = [{ id: 'b', name: 'Banka', type: 'bank', startDate: start(), opening: int(-10_000_00, 90_000_00) }, { id: 'm', name: 'Yemek', type: 'prepaid', startDate: start(), opening: int(0, 9000_00) }];
  for (let i = 0; i < int(1, 3); i++) { const cutDay = pick(DAYS); accounts.push({ id: `k${i}`, name: `Kart${i}`, type: 'credit', startDate: start(), opening: 0, cutDay, dueDay: r() < 0.15 ? cutDay : pick(DAYS), openingStatement: pick([0, amt(), -amt()]), openingPeriod: pick([0, amt(), -amt()]) }); }
  if (r() < 0.15) today = accounts.find((a) => a.type === 'credit')!.startDate; // açılış günü
  if (r() < 0.15) { const a = accounts.find((x) => x.type === 'credit')!; const c = S(dm(M(today), a.cutDay!)); if (accounts.every((x) => x.startDate <= c)) today = c; } // kesim günü
  for (const a of accounts) if (a.startDate > today) a.startDate = today; // form ileri tarih kabul etmiyor
  const cards = accounts.filter((a) => a.type === 'credit'), txs: Tx[] = [];
  for (let i = int(0, 25); i > 0; i--) {
    const date = S(base + pick([int(-250, 40), int(-40, 5)])), kind = pick(['expense', 'expense', 'expense', 'refund', 'transfer', 'income'] as const);
    const t: Tx = { id: `t${i}`, date, kind, accountId: kind === 'transfer' ? 'b' : kind === 'income' ? pick(['b', 'm']) : pick(accounts).id, amount: amt(), title: pick(['A', 'B', 'C']), category: pick(['Market', 'Diğer']), source: 'manual' };
    if (kind === 'transfer') t.toAccountId = pick([...cards.map((c) => c.id), 'm']);
    if (kind === 'expense' && t.accountId[0] === 'k') { t.installments = pick([1, 1, 2, 3, 6, 12, 36]); if (t.installments > 1 && r() < 0.3) t.firstCut = L.shiftCut(accounts.find((a) => a.id === t.accountId)!, date, int(-1, 1)); }
    txs.push(t);
  }
  const fixed: Fixed[] = Array.from({ length: int(0, 4) }, (_, i) => ({ id: `f${i}`, name: `F${i}`, amount: amt(), day: pick(DAYS), accountId: pick(accounts).id, category: 'Faturalar', context: 'Ev', startDate: S(base - int(0, 120)), endMonth: r() < 0.2 ? S(base + int(-60, 60)).slice(0, 7) : undefined }));
  let s: State = { ...emptyState(), accounts, txs, fixed, settings: { mainAccountId: 'b', mealAccountId: 'm' } };
  for (let i = 0, n = int(0, 3); i < n; i++) { const m = M(today) - i - int(0, 1), calc = S(dm(m, pick([15, 25, 27, 28, 31]))); if (s.payslips.some((p) => p.period === calc.slice(0, 7))) continue; const ov = int(0, 5000_00), extra = int(0, 5000_00);
    s = applyPayslip(s, { period: calc.slice(0, 7), calcDate: calc, baseNet: 0, overtimeHours: 0, overtimeNet: ov, extras: [{ name: 'Yurtiçi Harcırah', net: extra }], deductions: [{ name: 'Yemek Yardımı(Kart)', net: int(0, 6000_00) }], legalDeductions: 0, netPaid: int(10_000_00, 60_000_00) + ov + extra, verified: true }); }
  return { s, today };
}
/** Overview.tsx pay() ile aynı kayıt */
const pay = (s: State, d: L.Due, today: string): State => { const f = s.fixed.find((x) => x.id === d.key.split('|')[0]);
  return { ...s, txs: [...s.txs, d.kind === 'card' ? { id: 'P', date: today, kind: 'transfer', accountId: 'b', toAccountId: d.accountId, amount: d.amount, title: d.name, statement: d.key, source: 'manual' } : { id: 'P', date: today, kind: 'expense', accountId: f!.accountId, amount: f!.amount, title: f!.name, fixed: { id: f!.id, month: d.month! }, source: 'fixed' }] }; };
const each = (f: (s: State, today: string, r: () => number) => void) => { for (let i = 0; i < N; i++) { const r = rng(SEED * 1e6 + i), g = randomState(r); try { f(g.s, g.today, r); } catch (e: any) { e.message = `seed ${SEED}/${i} bugün ${g.today}: ${e.message}`; throw e; } } };
const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
const cardsOf = (s: State) => s.accounts.filter((a) => a.type === 'credit');

test('ekstreler başvuru modeliyle aynı; toplam = harcama - iade; ödeme kaybolmaz', () => each((s, today) => {
  for (const a of cardsOf(s)) {
    const st = L.statements(s, a, today), ref = refCard(s, a);
    assert.equal(new Set(st.map((x) => x.cut)).size, st.length);
    for (const x of st) {
      const m = M(x.cut); assert.equal(D(x.cut), dm(m, a.cutDay!)); assert.equal(x.amount, ref.owe.get(m) ?? 0);
      const want = dm(a.dueDay! > a.cutDay! ? m : m + 1, a.dueDay!); if (want > D(x.cut)) assert.equal(D(x.due), want); assert.ok(x.due > x.cut);
      assert.ok(x.paid >= 0 && x.remaining >= 0 && Number.isSafeInteger(x.amount + x.paid + x.remaining)); assert.equal(x.closed, x.cut < today);
    }
    assert.equal(sum(st.map((x) => x.amount)), sum([...ref.owe.values()]));
    // ödeme + alacak = kapanan borç + kullanılmayan
    let pool = ref.paid; const rem = [...ref.owe].sort((x, y) => x[0] - y[0]).map(([, v]) => { if (v < 0) { pool -= v; return 0; } const p = Math.min(v, pool); pool -= p; return v - p; });
    assert.equal(sum(st.map((x) => x.remaining)), sum(rem)); assert.ok(L.openPeriod(s, a, today).cut >= today);
  }
}));
test('bakiye ve ay sonu: başvuru modeli, NaN yok, günler kesintisiz', () => each((s, today) => {
  const f = L.forecast(s, today), b = s.accounts[0], end = dm(M(today), 31);
  let bal = b.opening, future = 0;
  for (const t of s.txs) { const v = (t.accountId === 'b' ? (t.kind === 'income' || t.kind === 'refund' ? 1 : -1) * t.amount : 0) + (t.toAccountId === 'b' ? t.amount : 0); if (t.date >= b.startDate && t.date <= today) bal += v; else if (t.date > today && D(t.date) <= end) future += v; }
  let out = 0;
  const open = (x: Fixed, m: number) => { const ms = S(dm(m, 1)).slice(0, 7); return S(dm(m, x.day)) >= x.startDate && (!x.endMonth || ms <= x.endMonth) && !s.txs.some((t) => t.fixed?.id === x.id && t.fixed.month === ms); };
  const s2 = { ...s, txs: [...s.txs, ...s.fixed.filter((x) => x.accountId[0] === 'k' && open(x, M(today))).map((x): Tx => ({ id: x.id, date: S(Math.max(D(today), dm(M(today), x.day))), kind: 'expense', accountId: x.accountId, amount: x.amount, title: '', source: 'fixed' }))] };
  for (const a of cardsOf(s)) for (const x of L.statements(s2, a, today)) if (D(x.due) <= end) out += x.remaining;
  for (const x of s.fixed) if (x.accountId === 'b') for (let m = M(today) - 12; m <= M(today); m++) if (open(x, m)) out += x.amount;
  const last = L.sortedPayslips(s).at(-1); let exp = 0;
  if (last && f.incomeDate) { assert.ok(f.incomeDate >= today && !s.payslips.some((p) => p.period === today.slice(0, 7))); exp = last.netPaid - last.overtimeNet - last.extras[0].net; }
  assert.equal(f.balance, bal); assert.equal(f.left, bal + future + exp - out); assert.equal(f.left, f.balance + f.income - f.due); assert.equal(f.days.at(-1)!.balance, f.left);
  assert.equal(f.days.length, end - D(today) + 1); assert.equal(sum(f.days.map((d) => d.in - d.out)), f.left - f.balance); assert.ok(f.days.every((d) => Number.isSafeInteger(d.balance)));
  assert.equal(sum(L.dues(s, today).filter((d) => !d.done && d.cash && !d.later).map((d) => d.amount)), out);
  for (const m of L.projection(s, today, 14)) { assert.ok(Number.isSafeInteger(m.single + m.installment + m.fixed) && m.single >= 0 && m.installment >= 0); }
}));
test('Ödedim ay sonunu değiştirmez, geri alınca eski hale döner', () => each((s, today) => {
  const f = L.forecast(s, today), list = L.dues(s, today);
  for (const d of list.filter((x) => !x.done && !x.estimated && x.cash && !x.later)) {
    const p = pay(s, d, today), after = L.dues(p, today); assert.equal(L.forecast(p, today).left, f.left);
    if (d.kind === 'card' && !list.some((x) => x.kind === 'card' && x.accountId === d.accountId && !x.done && x.cut! < d.cut!)) { const n = after.find((x) => x.key === d.key); assert.ok(n?.done); assert.equal(n!.undoTx, 'P'); }
    assert.deepEqual(L.dues({ ...p, txs: p.txs.filter((t) => t.id !== 'P') }, today), list);
  }
}));
test('kategori toplamı ay toplamına eşit; kayıt sırası sonucu değiştirmez', () => each((s, today, r) => {
  const m = today.slice(0, 7); assert.equal(sum(groupSpending(s, m, (t) => t.category ?? '').map((x) => x.amount)), monthTotal(s, m));
  const mixed = { ...s, txs: s.txs.map((t) => [r(), t] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]) };
  assert.deepEqual(L.forecast(mixed, today), L.forecast(s, today));
}));
test('her gün için: gün ilerleyince yalnızca zaman değişir, kart borcu değişmez', () => { for (let i = 0; i < 300; i++) { const g = randomState(rng(SEED * 7e6 + i)); for (const a of cardsOf(g.s)) { const debt = (d: string) => sum(L.statements(g.s, a, d).map((x) => x.remaining)); const z = debt(g.today); for (let k = 1; k < 70; k++) assert.equal(debt(S(D(g.today) + k)), z); } } });

/* ---------- Bilinen hatalar ---------- */
const bank: Account = { id: 'b', name: 'Ziraat banka', type: 'bank', startDate: '2026-11-01', opening: 50_000_00 };
const K = (id: string, name: string, p: Partial<Account> = {}): Account => ({ id, name, type: 'credit', startDate: '2026-11-01', opening: 0, cutDay: 16, dueDay: 26, ...p });
const st = (p: Partial<State>): State => ({ ...emptyState(), accounts: [bank, K('z', 'Ziraat kredi'), K('q', 'QNB kredi'), K('v', 'QNB sanal kredi')], settings: { mainAccountId: 'b' }, ...p });
let n = 0; const tx = (p: Partial<Tx>): Tx => ({ id: `x${n++}`, date: '2026-12-10', kind: 'expense', accountId: 'z', amount: 1000_00, title: 'X', source: 'manual', ...p });
const imp = (s: State, id: string, lines: string[]) => { const a = s.accounts.find((x) => x.id === id)!, p = planImport(s, a, parseStatement(lines, a.type)); return { p, s: { ...s, txs: [...s.txs, ...p.filter((x) => x.include).map((x) => x.tx)] } }; };
const rent: Fixed = { id: 'f', name: 'Kira', amount: 18_000_00, day: 5, accountId: 'b', category: 'Kira ve aidat', context: 'Ev', startDate: '2026-12-01' };
const slip = (period: string, calcDate: string): PayslipRecord => ({ period, calcDate, baseNet: 0, overtimeHours: 0, overtimeNet: 0, extras: [], deductions: [], legalDeductions: 0, netPaid: 40_000_00, verified: true });
const known = test;

known('birden çok kartta adsız kart ödemesi harcama sayılmaz', () => { const r = imp(st({ txs: [tx({ date: '2026-12-10' })] }), 'b', ['20.12.2026 KREDİ KARTI ÖDEMESİ -1.000,00']); assert.ok(r.p[0].tx.kind === 'transfer' || !r.p[0].include || r.p[0].note, `${r.p[0].tx.kind} left=${L.forecast(r.s, '2026-12-22').left} ay=${monthTotal(r.s, '2026-12')}`); });
known('QNB sanal ödemesi sanal karta gider', () => assert.equal(imp(st({}), 'b', ['20.12.2026 QNB SANAL KREDİ KARTI ÖDEME -1.000,00']).p[0].tx.toAccountId, 'v'));
known('ekstreden gelen kira sabit ödemeyi kapatır', () => assert.equal(L.forecast(imp(st({ fixed: [rent] }), 'b', ['05.12.2026 KİRA -18.000,00']).s, '2026-12-22').left, 32_000_00));
known('Ödedim 26 Aralık, gerçek ödeme 20 Aralık: iki kez girmez', () => assert.equal(imp(st({ txs: [tx({ kind: 'transfer', accountId: 'b', toAccountId: 'z', date: '2026-12-26', statement: 'z|2026-12-16' })] }), 'b', ['20.12.2026 ZİRAAT KREDİ KARTI ÖDEME -1.000,00']).p[0].include, false));
known('ödenmiş kart silinince banka bakiyesi değişmez ', () => { const s = st({ txs: [tx({}), tx({ kind: 'transfer', accountId: 'b', toAccountId: 'z', date: '2026-12-20' })] }); const del = removeAccount(s, 'z'); assert.equal(L.balance(del, bank, '2026-12-22'), L.balance(s, bank, '2026-12-22')); });
known('maaş ekstreden geldiyse yeniden beklenmez', () => { const s = applyPayslip(st({}), slip('2026-11', '2026-11-27')); assert.equal(L.forecast(imp(s, 'b', ['25.12.2026 MAAŞ +40.000,00']).s, '2026-12-25').income, 0); });
known('kasım bordrosu 5 Aralıkta yatıyorsa aralıkta tek maaş', () => assert.equal(L.forecast(applyPayslip(st({}), slip('2026-11', '2026-12-05')), '2026-12-03').income, 40_000_00));
known('bordro 27, ekstrede maaş 31: iki kez girmez', () => assert.equal(imp(applyPayslip(st({}), slip('2026-12', '2026-12-27')), 'b', ['31.12.2026 MAAŞ +40.000,00']).p[0].include, false));
known('yalnız taksit satırlı ikinci ekstre aynı alışverişi yeniden eklemez', () => { const a = imp(st({}), 'z', ['10.11.2026 TEKNOSA 1/6 1.000,00']); assert.equal(imp(a.s, 'z', ['10.11.2026 TEKNOSA 2/6 1.000,00']).p[0].include, false); });
known('kesim günü elle girilen taksit, sonraki ekstrede 1/6 gelince eşleşir', () => assert.equal(imp(st({ txs: [tx({ date: '2026-12-16', amount: 6000_00, installments: 6, title: 'Teknosa' })] }), 'z', ['16.12.2026 TEKNOSA 1/6 1.000,00', '05.01.2027 MARKET 50,00']).p[0].include, false));
const two = () => st({ txs: [tx({ date: '2026-11-10', amount: 500_00 }), tx({ date: '2026-12-10', amount: 800_00 })] });
known('eski borç dururken yeni ekstreye Ödedim o satırı kapatır', () => { const s = two(), d = L.dues(s, '2026-12-22').find((x) => x.key === 'z|2026-12-16')!; assert.equal(L.dues(pay(s, d, '2026-12-22'), '2026-12-22').find((x) => x.key === d.key)!.done, true); });
known('aynı ekstreye ikinci Ödedim: Geri al son ödemeyi alır', () => { const s = st({ txs: [tx({ amount: 1200_00 }), tx({ id: 'ilk', kind: 'transfer', accountId: 'b', toAccountId: 'z', date: '2026-12-20', amount: 1000_00, statement: 'z|2026-12-16' })] }); const d = L.dues(s, '2026-12-22').find((x) => !x.done)!; assert.equal(L.dues(pay(s, d, '2026-12-22'), '2026-12-22').find((x) => x.key === d.key)!.undoTx, 'P'); });
known('kesimden önceki karttan abonelik bu ayın ekstresine girer', () => { const s = st({ fixed: [{ ...rent, day: 14, amount: 300_00, accountId: 'z' }] }), d = L.dues(s, '2026-12-14')[0]; assert.equal(L.forecast(s, '2026-12-14').left, L.forecast(pay(s, d, '2026-12-14'), '2026-12-14').left); });
known('ocak yükünde aralık aboneliği bir kez görünür', () => { const s = st({ fixed: [{ ...rent, day: 20, amount: 300_00, accountId: 'z' }] }), d = L.dues(s, '2026-12-20')[0], p = L.projection(pay(s, d, '2026-12-20'), '2026-12-20')[0]; assert.equal(p.single + p.fixed, 300_00); });
known('kesim günü açılan kartta kesilmiş ekstre gecikmiş görünmez', () => { const s = st({ accounts: [bank, K('z', 'Z', { startDate: '2026-12-16', openingStatement: 900_00 })] }); assert.equal(L.dues(s, '2026-12-16')[0].date, '2026-12-26'); });
known('miktarı yanlış okunan tek ürün endeksi bozmaz', () => { const s = st({ txs: ['2026-11-10', '2026-12-10'].map((date, i) => tx({ date, items: [...['Süt', 'Ekmek', 'Peynir', 'Yağ'].map((name) => ({ name, qty: 1, unit: 'adet' as const, total: 100_00 })), { name: 'Çay', qty: i ? 0.1 : 1, unit: 'kg' as const, total: 100_00 }] })) }); assert.ok(priceChanges(s).index! < 20, String(priceChanges(s).index)); });
known('ay sonu maaşı şubattan sonra 28ine kaymaz', () => assert.equal(L.forecast([slip('2027-01', '2027-01-31'), slip('2027-02', '2027-02-28')].reduce(applyPayslip, st({})), '2027-03-29').income, 40_000_00));
known('kısa ayda son ödeme bir ay ileri atlamaz', () => assert.ok(L.dueFor(K('z', 'Z', { cutDay: 28, dueDay: 30 }), '2027-02-28') < '2027-03-28'));
known('ocak başında ödenecek kesilmiş ekstre aralık sonunda listede görünür', () => { const s = st({ accounts: [bank, K('z', 'Z', { cutDay: 25, dueDay: 5 })], txs: [tx({})] }); assert.equal(L.dues(s, '2026-12-31').length, 1); });
known('ürün toplamı fiş indirimini düşer', () => { const s = st({ txs: [tx({ amount: 50_00, discount: 50_00, items: [{ name: 'Süt', qty: 1, unit: 'lt', total: 100_00 }] })] }); assert.equal(products(s)[0].total, 50_00); });
