import type { Account, State, Tx, PayslipRecord, Fixed } from './types.ts';
import { addDays, addMonths, dateIn, dayOf, diffDays, monthName, monthOf } from './dates.ts';

export const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/* ---------- Kredi kartı dönemleri ---------- */
const card = (a: Account) => ({ cut: a.cutDay ?? 1, due: a.dueDay ?? 11 });
/** İşlemin gireceği ilk hesap kesimi. Kesim günü yapılan harcama o kesime girer. */
export function cutFor(a: Account, date: string): string {
  const c = dateIn(monthOf(date), card(a).cut);
  return date <= c ? c : dateIn(addMonths(monthOf(date), 1), card(a).cut);
}
export const shiftCut = (a: Account, cut: string, n: number) => dateIn(addMonths(monthOf(cut), n), card(a).cut);
export function dueFor(a: Account, cut: string): string {
  const { cut: c, due } = card(a), d = dateIn(due > c ? monthOf(cut) : addMonths(monthOf(cut), 1), due);
  return d > cut ? d : addDays(cut, due - c); // kısa aylarda iki gün aynı güne sıkışırsa
}
/** Toplamı kuruş kaybetmeden taksitlere böler; artan kuruş ilk taksittedir. */
export function splitAmount(total: number, n: number): number[] {
  const each = Math.trunc(total / n);
  return Array.from({ length: n }, (_, i) => (i === 0 ? total - each * (n - 1) : each));
}
/** Kart eklendiğinde açık olan dönem. Kesim günü eklenen kartta girilen "kesilmiş ekstre" o günün ekstresidir. */
export const openingCut = (a: Account) => { const c = cutFor(a, a.startDate); return c === a.startDate ? shiftCut(a, c, 1) : c; };
export interface Statement { cut: string; due: string; amount: number; installment: number; paid: number; remaining: number; closed: boolean }
export function statements(s: State, a: Account, today: string): Statement[] {
  const openCut = openingCut(a);
  const map = new Map<string, { amount: number; installment: number }>();
  const add = (cut: string, v: number, inst: boolean) => { const e = map.get(cut) ?? { amount: 0, installment: 0 }; e.amount += v; if (inst) e.installment += v; map.set(cut, e); };
  add(shiftCut(a, openCut, -1), a.openingStatement ?? 0, false);
  add(openCut, a.openingPeriod ?? 0, false);
  add(cutFor(a, today), 0, false);
  let pool = 0;
  const tagged = new Map<string, number>(); // ay → o ekstre için yapılan ödeme
  for (const t of s.txs) {
    if (t.kind === 'transfer' && t.toAccountId === a.id && t.date >= a.startDate) { const m = t.statement?.startsWith(`${a.id}|`) ? monthOf(t.statement.slice(a.id.length + 1)) : ''; if (m) tagged.set(m, (tagged.get(m) ?? 0) + t.amount); else pool += t.amount; }
    if (t.accountId !== a.id || (t.kind !== 'expense' && t.kind !== 'refund')) continue;
    const n = t.kind === 'expense' ? Math.max(1, t.installments ?? 1) : 1;
    let first = t.firstCut ?? cutFor(a, t.date);
    if (!t.firstCut && first < openCut && t.date >= a.startDate) first = openCut;
    splitAmount(t.kind === 'refund' ? -t.amount : t.amount, n).forEach((v, i) => {
      const cut = shiftCut(a, first, i);
      if (cut > openCut || (cut === openCut && t.date >= a.startDate)) add(cut, v, n > 1);
    });
  }
  const list = [...map].sort(([x], [y]) => x.localeCompare(y));
  for (const [m, v] of tagged) if (!list.some(([cut]) => monthOf(cut) === m)) pool += v;
  // Önce ekstresi belli ödemeler, artanı ve diğerleri en eski borçtan başlayarak
  const own = list.map(([cut, e]) => { const v = tagged.get(monthOf(cut)) ?? 0, use = Math.min(v, Math.max(0, e.amount)); pool += v - use; return use; });
  return list.map(([cut, e], i) => {
    if (e.amount < 0) pool -= e.amount; // alacak sonraki döneme aktarılır
    const owed = Math.max(0, e.amount), extra = Math.min(pool, owed - own[i]), paid = own[i] + extra;
    pool -= extra;
    return { cut, due: dueFor(a, cut), amount: e.amount, installment: e.installment, paid, remaining: owed - paid, closed: cut < today };
  });
}
export const openPeriod = (s: State, a: Account, today: string) => statements(s, a, today).find((x) => x.cut >= today)!;

/* ---------- Banka ve ön ödemeli kart bakiyesi ---------- */
export function effect(t: Tx, id: string): number {
  let v = 0;
  if (t.accountId === id) v += t.kind === 'income' || t.kind === 'refund' ? t.amount : -t.amount;
  if (t.kind === 'transfer' && t.toAccountId === id) v += t.amount;
  return v;
}
export const balance = (s: State, a: Account, today: string) => a.opening + s.txs.reduce((n, t) => (t.date >= a.startDate && t.date <= today ? n + effect(t, a.id) : n), 0);

/* ---------- Bordro ---------- */
const VARIABLE = /harcirah|ikramiye|prim|avans/;
export const isMeal = (name: string) => /yemek/.test(norm(name)) && /kart/.test(norm(name));
export const variableExtras = (p: PayslipRecord) => p.extras.filter((e) => VARIABLE.test(norm(e.name)));
/** Mesai, harcırah ve ikramiye dışında her ay gelen net tutar */
export const regularNet = (p: PayslipRecord) => p.netPaid - p.overtimeNet - variableExtras(p).reduce((n, e) => n + e.net, 0);
export const mealAmount = (p: PayslipRecord) => p.deductions.filter((d) => isMeal(d.name)).reduce((n, d) => n + d.net, 0);
export const sortedPayslips = (s: State) => [...s.payslips].sort((a, b) => a.period.localeCompare(b.period));

/* ---------- Bu ayın ödemeleri ---------- */
export interface Due { key: string; name: string; date: string; amount: number; done: boolean; cash: boolean; estimated: boolean; later: boolean; kind: 'card' | 'fixed'; accountId: string; cut?: string; month?: string; undoTx?: string; partial?: number }
const fixedActive = (f: Fixed, month: string) => dateIn(month, f.day) >= f.startDate && (!f.endMonth || month <= f.endMonth);
const fixedTx = (s: State, f: Fixed, m: string) => s.txs.find((t) => t.fixed?.id === f.id && t.fixed.month === m);
const isCredit = (s: State, id: string) => s.accounts.find((a) => a.id === id)?.type === 'credit';
/** Karttan ödenen, henüz çekilmemiş sabit ödemeleri ekstrelere işlemek için geçici işlemler */
function pendingCardFixed(s: State, today: string, months: number): Tx[] {
  const out: Tx[] = [];
  for (const f of s.fixed) if (isCredit(s, f.accountId)) for (let i = 0; i <= months; i++) {
    const m = addMonths(monthOf(today), i); if (!fixedActive(f, m) || fixedTx(s, f, m)) continue;
    const d = dateIn(m, f.day); out.push({ id: `@${f.id}|${m}`, date: d < today ? today : d, kind: 'expense', accountId: f.accountId, amount: f.amount, title: f.name, source: 'fixed' });
  }
  return out;
}
export function dues(s: State, today: string): Due[] {
  const month = monthOf(today), end = dateIn(month, 31), out: Due[] = [];
  const next = { ...s, txs: [...s.txs, ...pendingCardFixed(s, today, 0)] };
  for (const a of s.accounts.filter((x) => x.type === 'credit')) for (const st of statements(next, a, today)) {
    if (st.amount <= 0 || (st.due > end && !st.closed)) continue;
    const key = `${a.id}|${st.cut}`, name = `${a.name} ekstresi`, tags = s.txs.filter((t) => t.statement?.startsWith(`${a.id}|`) && monthOf(t.statement.slice(a.id.length + 1)) === monthOf(st.cut)), quick = tags.at(-1);
    const base = { key, name, date: st.due, cash: true, kind: 'card' as const, accountId: a.id, cut: st.cut, undoTx: quick?.id, later: st.due > end };
    if (st.remaining > 0) out.push({ ...base, amount: st.remaining, done: false, estimated: !st.closed, partial: st.paid || undefined });
    else if (monthOf(st.due) >= month || (quick && monthOf(quick.date) === month)) out.push({ ...base, amount: st.amount, done: true, estimated: false });
  }
  for (const f of s.fixed) {
    const cash = s.accounts.find((a) => a.id === f.accountId)?.type === 'bank';
    for (let m = addMonths(month, -12); m <= month; m = addMonths(m, 1)) {
      if (!fixedActive(f, m)) continue;
      const tx = fixedTx(s, f, m); if (tx && m !== month) continue;
      out.push({ key: `${f.id}|${m}`, name: m === month ? f.name : `${f.name} (${monthName(m)})`, date: dateIn(m, f.day), amount: tx?.amount ?? f.amount, done: !!tx, cash, estimated: false, later: false, kind: 'fixed', accountId: f.accountId, month: m, undoTx: tx?.id });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'tr'));
}
/** Cumartesi ve pazara gelen son ödeme günü pazartesiye uzar. */
export const businessDay = (d: string) => { const [y, m, x] = d.split('-').map(Number), w = new Date(Date.UTC(y, m - 1, x)).getUTCDay(); return w === 6 ? addDays(d, 2) : w === 0 ? addDays(d, 1) : d; };

/* ---------- Maaş takvimi ---------- */
const monthDiff = (a: string, b: string) => { const n = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)); return n(b) - n(a); };
/** Bir dönemin maaşı yattıysa true: bordrosu, "yattı" kaydı ya da benzer tutarda banka girişi varsa. */
export function salaryArrived(s: State, period: string, payDate: string): boolean {
  if (s.payslips.some((p) => p.period === period) || s.txs.some((t) => t.payslip === period)) return true;
  const last = sortedPayslips(s).at(-1), want = last ? regularNet(last) : 0, banks = new Set(s.accounts.filter((a) => a.type === 'bank').map((a) => a.id));
  return want > 0 && s.txs.some((t) => t.kind === 'income' && !t.payslip && banks.has(t.accountId) && t.amount >= want * 0.7 && Math.abs(diffDays(t.date, payDate)) <= 8);
}
export interface PayMonth { period: string; date: string; arrived: boolean }
/** Son bordrodan sonraki dönemler, bu ay dahil */
export function salaryCalendar(s: State, today: string): PayMonth[] {
  const all = sortedPayslips(s), last = all.at(-1); if (!last) return [];
  const shift = monthDiff(last.period, monthOf(last.calcDate)), day = Math.max(...all.slice(-3).map((p) => dayOf(p.calcDate))), out: PayMonth[] = [];
  for (let m = addMonths(monthOf(last.calcDate), 1); m <= monthOf(today) && out.length < 24; m = addMonths(m, 1)) { const period = addMonths(m, -shift), date = dateIn(m, day); out.push({ period, date, arrived: salaryArrived(s, period, date) }); }
  return out;
}

/* ---------- Ay sonu tahmini ---------- */
export interface Day { date: string; balance: number; out: number; in: number }
export interface Forecast { balance: number; income: number; incomeDate?: string; due: number; left: number; nextMonth: number; days: Day[]; missingPay: PayMonth[] }
export function forecast(s: State, today: string): Forecast {
  const month = monthOf(today), end = dateIn(month, 31);
  const banks = s.accounts.filter((a) => a.type === 'bank');
  const main = banks.find((a) => a.id === s.settings.mainAccountId) ?? banks[0];
  const start = banks.reduce((n, a) => n + balance(s, a, today), 0);
  const last = sortedPayslips(s).at(-1), cal = salaryCalendar(s, today), now = cal.find((c) => monthOf(c.date) === month);
  const expected = last && now && !now.arrived && now.date >= today && banks.length ? regularNet(last) : 0;
  const all = dues(s, today).filter((d) => !d.done && d.cash), open = all.filter((d) => !d.later);
  const flows = new Map<string, { in: number; out: number }>();
  const put = (d: string, v: number) => { const e = flows.get(d) ?? { in: 0, out: 0 }; if (v > 0) e.in += v; else e.out -= v; flows.set(d, e); };
  if (expected) put(now!.date, expected);
  open.forEach((d) => put(d.date < today ? today : d.date, -d.amount));
  let futureIn = 0, futureOut = 0;
  for (const t of s.txs) if (t.date > today && t.date <= end) {
    const v = banks.reduce((n, a) => (t.date >= a.startDate ? n + effect(t, a.id) : n), 0);
    if (v) { put(t.date, v); if (v > 0) futureIn += v; else futureOut -= v; }
  }
  const days: Day[] = [];
  let run = start;
  for (let d = today; d <= end; d = addDays(d, 1)) { const f = flows.get(d) ?? { in: 0, out: 0 }; run += f.in - f.out; days.push({ date: d, balance: run, ...f }); }
  const sum = (l: Due[]) => l.reduce((n, d) => n + d.amount, 0);
  return { balance: start, income: expected + futureIn, incomeDate: expected ? now!.date : undefined, due: sum(open) + futureOut, left: run, nextMonth: sum(all.filter((d) => d.later)), days, missingPay: main ? cal.filter((c) => !c.arrived && c.date < today && c.date >= main.startDate) : [] };
}

export interface MonthLoad { month: string; single: number; installment: number; fixed: number }
export function projection(s: State, today: string, count = 6): MonthLoad[] {
  const next = { ...s, txs: [...s.txs, ...pendingCardFixed(s, today, count)] }, credit = s.accounts.filter((a) => a.type === 'credit');
  const known = credit.flatMap((a) => statements(s, a, today)), full = credit.flatMap((a) => statements(next, a, today));
  const sum = (l: Statement[], m: string) => l.filter((c) => monthOf(c.due) === m).reduce((n, c) => n + c.remaining, 0);
  return Array.from({ length: count }, (_, i) => {
    const month = addMonths(monthOf(today), i + 1), base = sum(known, month);
    const installment = known.filter((c) => monthOf(c.due) === month).reduce((n, c) => n + Math.max(0, Math.min(c.installment, c.remaining)), 0);
    const cash = s.fixed.filter((f) => !isCredit(s, f.accountId) && fixedActive(f, month) && !fixedTx(s, f, month)).reduce((n, f) => n + f.amount, 0);
    return { month, installment, single: base - installment, fixed: cash + sum(full, month) - base };
  });
}
