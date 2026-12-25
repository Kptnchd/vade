import { carTips } from './car.ts';
import type { Account, State, Tx } from './types.ts';
import { addMonths, dateIn, dateLabel, dayOf, daysIn, diffDays, monthName, monthOf } from './dates.ts';
import { balance, cutFor, dues, dueFor, forecast, gaps, lastFact, norm, projection, schedule, shiftCut, sortedPayslips, splitAmount, statements, type MonthLoad } from './ledger.ts';
import { groupSpending, isSpending, priceChanges, products } from './insights.ts';

/** Son aylarda düzenli tekrar eden, sabit ödemelerde olmayan harcamalar */
export interface Recurring { title: string; amount: number; day: number; accountId: string; category: string; months: number }
export function recurring(s: State, today: string): Recurring[] {
  const groups = new Map<string, Tx[]>();
  for (const t of s.txs) if (t.kind === 'expense' && !t.fixed && !['Market', 'Yeme içme', 'Ulaşım'].includes(t.category ?? '') && (t.installments ?? 1) === 1 && !t.items?.length && diffDays(t.date, today) <= 200 && t.date <= today) { const k = `${norm(t.title)}|${t.accountId}`; groups.set(k, [...(groups.get(k) ?? []), t]); }
  const out: Recurring[] = [];
  for (const [k, list] of groups) {
    if ((s.settings.dismissed ?? []).includes(`tekrar:${k}`)) continue;
    const l = list.sort((a, b) => a.date.localeCompare(b.date)), months = [...new Set(l.map((t) => monthOf(t.date)))];
    if (months.length < 3 || l.length !== months.length || diffDays(l.at(-1)!.date, today) > 45) continue;
    if (months.some((m, i) => i > 0 && addMonths(months[i - 1], 1) !== m)) continue;
    const a = l.map((t) => t.amount), d = l.map((t) => dayOf(t.date));
    if (Math.max(...a) > Math.min(...a) * 1.35 || Math.max(...d) - Math.min(...d) > 6) continue;
    if (s.fixed.some((f) => norm(f.name) === norm(l[0].title))) continue;
    const last = l.at(-1)!;
    out.push({ title: last.title, amount: last.amount, day: dayOf(last.date), accountId: last.accountId, category: last.category ?? 'Diğer', months: months.length });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

export interface BudgetLine { category: string; limit: number; spent: number; pace: number }
/** pace: bu hızla ay sonunda ulaşılacak tutar. Ay başında tek alışveriş yanıltmasın diye ilk 5 gün hesaplanmaz. */
export function budgets(s: State, month: string, today: string): BudgetLine[] {
  const spent = new Map(groupSpending(s, month, (t) => t.category ?? 'Diğer').map((g) => [g.name, g.amount]));
  const d = dayOf(today), now = month === monthOf(today);
  return Object.entries(s.budgets ?? {}).filter(([, v]) => v > 0).map(([category, limit]) => { const x = spent.get(category) ?? 0; return { category, limit, spent: x, pace: now && d > 5 ? Math.round((x / d) * daysIn(month)) : x }; }).sort((a, b) => b.spent / b.limit - a.spent / a.limit);
}

/** Ay sonuna kadar günde harcanabilecek tutar. En düşük bakiyeli gün sınırdır, yalnızca ay sonu değil. */
export function dailyAllowance(s: State, today: string): { perDay: number; days: number } | null {
  if (!s.accounts.some((a) => a.type === 'bank')) return null;
  const f = forecast(s, today);
  return { perDay: Math.max(0, Math.floor(Math.min(...f.days.map((d, i) => d.balance / (i + 1))))), days: f.days.length };
}

export interface WhatIf { firstDue: string; monthly: number; before: MonthLoad[]; after: MonthLoad[]; left: number; leftBefore: number; tight?: string }
/** Bir alışverişi kaydetmeden önce etkisini gösterir. */
export function whatIf(s: State, a: Account, amount: number, installments: number, today: string): WhatIf {
  const n = a.type === 'credit' ? installments : 1;
  const tx: Tx = { id: '@deneme', date: today, kind: 'expense', accountId: a.id, amount, title: 'Deneme', installments: n, source: 'manual' };
  const next = { ...s, txs: [...s.txs, tx] }, span = Math.min(12, Math.max(6, n + 1));
  const before = projection(s, today, span), after = projection(next, today, span), sum = (m: MonthLoad) => m.single + m.installment + m.fixed;
  const income = regularIncome(s);
  const tight = income ? after.find((m, i) => sum(m) > income * 0.7 && sum(m) > sum(before[i]))?.month : undefined;
  return { firstDue: a.type === 'credit' ? dueFor(a, cutFor(a, today)) : today, monthly: splitAmount(amount, n)[0], before, after, left: forecast(next, today).left, leftBefore: forecast(s, today).left, tight };
}
export const regularIncome = (s: State) => { const p = sortedPayslips(s).at(-1); return p ? p.netPaid - p.overtimeNet - p.extras.filter((e) => /harcirah|ikramiye|prim|avans/.test(norm(e.name))).reduce((n, e) => n + e.net, 0) : 0; };

/** Biten taksitler: ay ve o aydan sonra boşalacak tutar */
export function endingInstallments(s: State, today: string): { title: string; monthly: number; lastDue: string; left: number; id: string }[] {
  return s.txs.filter((t) => t.kind === 'expense' && (t.installments ?? 1) > 1).flatMap((t) => {
    const a = s.accounts.find((x) => x.id === t.accountId); if (!a || a.type !== 'credit') return [];
    const fact = lastFact(a)?.cut ?? '', parts = schedule(a, t).map((p) => ({ ...p, due: dueFor(a, p.cut) })), open = parts.filter((p) => p.due >= today && (p.cut > fact || !t.parts || t.parts.some((x) => x.cut === p.cut)));
    return open.length ? [{ title: t.title, monthly: open.at(-1)!.amount, lastDue: open.at(-1)!.due, left: open.length, id: t.id }] : [];
  }).sort((a, b) => a.lastDue.localeCompare(b.lastDue));
}

export interface MonthFlow { month: string; income: number; spending: number }
export function monthFlows(s: State, today: string, count = 6): MonthFlow[] {
  const out = Array.from({ length: count }, (_, i) => ({ month: addMonths(monthOf(today), i - count + 1), income: 0, spending: 0 }));
  const by = new Map(out.map((m) => [m.month, m])), prepaid = new Set(s.accounts.filter((a) => a.type === 'prepaid').map((a) => a.id));
  for (const t of s.txs) { const m = by.get(monthOf(t.date)); if (!m) continue; if (t.kind === 'income' && !(t.payslip && !prepaid.has(t.accountId))) m.income += t.amount; else if (isSpending(t)) m.spending += t.kind === 'refund' ? -t.amount : t.amount; }
  for (const t of s.txs) if (t.payslip && t.kind === 'income' && !prepaid.has(t.accountId) && !s.payslips.some((p) => p.period === t.payslip)) { const m = by.get(monthOf(t.date)); if (m) m.income += t.amount; }
  for (const p of s.payslips) { const m = by.get(monthOf(p.calcDate)); if (m) m.income += p.netPaid; }
  return out;
}

/** İş için cebinden ödediklerin */
export const reimbursable = (s: State) => s.txs.filter((t) => t.kind === 'expense' && t.context === 'İş' && !t.reimbursed).sort((a, b) => b.date.localeCompare(a.date));

export interface Store { store: string; total: number; found: number; missing: string[] }
/** Listedeki ürünleri kendi fişlerindeki son fiyatlarla mağaza mağaza toplar. */
export function basket(s: State, keys: string[]): Store[] {
  const all = products(s).filter((p) => keys.includes(p.key)), stores = new Map<string, Store>();
  for (const n of new Set(all.flatMap((p) => p.points.map((x) => x.store)))) stores.set(n, { store: n, total: 0, found: 0, missing: [] });
  for (const p of all) { const typical = p.qty / p.times; for (const st of stores.values()) { const last = p.points.filter((x) => x.store === st.store).at(-1); if (last) { st.total += Math.round(last.unitPrice * typical); st.found++; } else st.missing.push(p.name); } }
  return [...stores.values()].sort((a, b) => b.found - a.found || a.total - b.total);
}

export interface Tip { id: string; tone: 'warn' | 'info' | 'good'; text: string; go?: string }
/** Özet sayfasındaki kısa uyarılar. En çok dört tane, en önemlisi önce. */
export function tips(s: State, today: string, tl: (k: number) => string): Tip[] {
  const out: Tip[] = [], month = monthOf(today), f = forecast(s, today), off = s.settings.dismissed ?? [];
  const add = (id: string, tone: Tip['tone'], text: string, go?: string) => { if (!off.includes(id)) out.push({ id, tone, text, go }); };
  for (const t of carTips(s, today)) add(t.id, t.tone, t.text, 'arac');
  const neg = f.days.find((d) => d.balance < 0);
  if (neg && s.accounts.some((a) => a.type === 'bank')) add(`eksi:${neg.date}`, 'warn', `${dateLabel(neg.date)} günü banka hesabın ${tl(Math.abs(neg.balance))} eksiye düşüyor.`);
  for (const a of s.accounts.filter((x) => x.type === 'credit' && lastFact(x)?.rate)) {
    const roll = statements(s, a, today).find((x) => x.rolled)?.rolled; if (!roll) continue;
    const cost = Math.round((roll * lastFact(a)!.rate! * 1.3) / 100);
    add(`faiz:${a.id}:${lastFact(a)!.cut}`, 'warn', `${a.name}: ${tl(roll)} borç faizle yeni ekstreye geçiyor. Kapatmazsan yaklaşık ${tl(cost)} faiz ve vergi eklenir.`, 'hesaplar');
  }
  for (const a of s.accounts) { const g = gaps(a).flatMap((x) => x.months); if (g.length) add(`eksik:${a.id}:${g.join()}`, 'info', `${a.name}: ${g.map((m) => monthName(m)).join(', ')} ayında kesilen ekstre yüklü değil. O dönemin harcaması eksik görünür, borcun yine de doğru.`, 'hesaplar'); }
  for (const b of budgets(s, month, today)) { if (b.spent > b.limit) add(`butce:${month}:${b.category}`, 'warn', `${b.category} bütçesini ${tl(b.spent - b.limit)} aştın.`, 'harcama'); else if (b.pace > b.limit * 1.1) add(`hiz:${month}:${b.category}`, 'info', `Bu hızla ${b.category} harcaman ay sonunda ${tl(b.pace)} olur, bütçen ${tl(b.limit)}.`, 'harcama'); }
  for (const a of s.accounts.filter((x) => x.type === 'prepaid')) {
    const spent = s.txs.filter((t) => t.accountId === a.id && t.kind === 'expense' && t.date <= today && diffDays(t.date, today) < 30 && t.date >= a.startDate).reduce((n, t) => n + t.amount, 0), days = Math.min(30, diffDays(a.startDate, today) + 1), bal = balance(s, a, today);
    if (spent > 0 && days >= 7 && bal > 0) { const left = Math.floor(bal / (spent / days)), toEnd = diffDays(today, dateIn(month, 31)); if (left < toEnd) add(`kart:${month}:${a.id}`, 'info', `${a.name} bu hızla ${left < 1 ? 'bugün' : `${left} gün içinde`} biter.`, 'hesaplar'); }
  }
  for (const r of recurring(s, today).slice(0, 1)) add(`tekrar:${norm(r.title)}|${r.accountId}`, 'info', `${r.title} ${r.months} aydır düzenli çekiliyor (${tl(r.amount)}). Sabit ödemelere eklersen tahmine girer.`, 'hesaplar');
  const p = priceChanges(s).items.find((c) => !c.suspicious && c.pct >= 15 && diffDays(c.toDate, today) <= 30);
  if (p) add(`fiyat:${p.product.key}:${p.toDate}`, 'info', `${p.product.name} ${monthName(monthOf(p.fromDate))} ayından beri %${Math.round(p.pct)} pahalandı.${p.cheapest ? ` Son 60 günde en ucuzu ${p.cheapest.store}.` : ''}`, 'fiyatlar');
  const e = endingInstallments(s, today).filter((x) => x.left === 1)[0];
  if (e) add(`taksit:${e.title}:${e.lastDue}`, 'good', `${e.title} taksidi ${dateLabel(e.lastDue)} ödemesiyle bitiyor. Ayda ${tl(e.monthly)} boşalacak.`);
  const w = reimbursable(s).reduce((n, t) => n + t.amount, 0); if (w > 0) add(`is:${month}`, 'info', `İş için cebinden ödeyip geri almadığın ${tl(w)} var.`, 'harcama');
  const last = s.settings.lastBackup; if (!s.demo && s.txs.length >= 10 && (!last || diffDays(last, today) >= 14)) add(`yedek:${month}:${Math.ceil(dayOf(today) / 14)}`, 'info', last ? `Son yedeğin ${diffDays(last, today)} gün önce.` : 'Henüz yedek almadın. Kayıtların yalnızca bu tarayıcıda.', 'hesaplar');
  const rank = { warn: 0, good: 1, info: 2 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]).slice(0, 4);
}

/** Son aylarda banka hesabından yapılan sabit dışı harcamaya göre, ay sonuna kadar beklenen tutar */
export function usualRemaining(s: State, today: string): number {
  const banks = new Set(s.accounts.filter((a) => a.type === 'bank').map((a) => a.id)), m = monthOf(today), first = s.txs.reduce((x, t) => (banks.has(t.accountId) && t.kind === 'expense' && t.date < x ? t.date : x), today), l: number[] = [];
  for (let i = 1; i <= 3; i++) { const k = addMonths(m, -i); if (dateIn(k, 1) >= first) l.push(s.txs.reduce((n, t) => (t.kind === 'expense' && !t.fixed && banks.has(t.accountId) && monthOf(t.date) === k ? n + t.amount : n), 0)); }
  if (!l.length) return 0;
  const a = l.sort((x, y) => x - y), mid = a[a.length >> 1];
  return Math.round((mid * (daysIn(m) - dayOf(today))) / daysIn(m));
}

export interface Doc { name: string; done: boolean; detail: string }
/** Son dönemde hangi belgelerin yüklendiği */
export function checklist(s: State, today: string): Doc[] {
  const out: Doc[] = [];
  const pay = sortedPayslips(s).at(-1);
  if (pay) { const next = addMonths(pay.period, 1), due = addMonths(monthOf(pay.calcDate), 1), late = due < monthOf(today) || (due === monthOf(today) && dayOf(today) > dayOf(pay.calcDate)); out.push({ name: 'Bordro', done: !late, detail: late ? `${monthName(next)} bordrosu eksik` : `Son yüklenen ${monthName(pay.period)}` }); }
  for (const a of s.accounts) {
    const rows = s.txs.filter((t) => t.source === 'statement' && (t.accountId === a.id || (a.type !== 'credit' && t.toAccountId === a.id)));
    const fact = lastFact(a);
    if (a.type === 'credit' && fact) { const next = shiftCut(a, fact.cut, 1), done = next >= today || diffDays(next, today) < 2, g = gaps(a).flatMap((x) => x.months); out.push({ name: a.name, done: done && !g.length, detail: `${done ? `Son ekstre ${dateLabel(fact.cut)}` : `${dateLabel(next)} ekstresi eksik`}${g.length ? `, eksik aylar: ${g.map((m) => monthName(m)).join(', ')}` : ''}` }); }
    else if (a.type === 'credit') { const open = cutFor(a, today), cut = open === today ? open : shiftCut(a, open, -1); if (cut <= a.startDate) continue; const from = shiftCut(a, cut, -1), done = rows.some((t) => t.date > from && t.date <= cut); out.push({ name: a.name, done, detail: done ? `${dateLabel(cut)} ekstresi yüklü` : `${dateLabel(cut)} ekstresi eksik` }); }
    else { if (diffDays(a.startDate, today) < 25) continue; const last = rows.reduce((x, t) => (t.date > x ? t.date : x), ''), done = !!last && diffDays(last, today) <= 31; out.push({ name: a.name, done, detail: last ? `Son hareket ${dateLabel(last)}` : 'Hesap hareketleri yüklenmedi' }); }
  }
  return out;
}
