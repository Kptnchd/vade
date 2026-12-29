import { CAR_KINDS, type State, type Tx } from './types.ts';
import { diffDays, validDate } from './dates.ts';
import { norm } from './ledger.ts';
const obj = (x: any): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: any): x is string => typeof x === 'string', str = (x: any) => text(x) && x.length > 0 && x.length < 400, opt = (x: any, f: (y: any) => boolean) => x === undefined || x === null || f(x);
/** Tutarlar 100 milyar lirayı geçemez; toplamlar da güvenli sayı aralığında kalır. */
const int = (x: any) => Number.isSafeInteger(x) && Math.abs(x) <= 1e13, qty = (x: any) => Number.isFinite(x) && Math.abs(x) <= 1e9;
const date = (x: any) => text(x) && validDate(x) && x >= '1900' && x < '2200', month = (x: any) => text(x) && /^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(x), day = (x: any) => int(x) && x >= 1 && x <= 31, bool = (x: any) => typeof x === 'boolean';
const list = (x: any, f: (y: any) => boolean) => Array.isArray(x) && x.every(f), dict = (x: any, f: (y: any) => boolean) => obj(x) && Object.values(x).every(f), lines = (x: any) => list(x, (l) => obj(l) && str(l.name) && int(l.net));
const okFact = (f: any) => obj(f) && date(f.cut) && int(f.prev) && int(f.total) && opt(f.due, date) && opt(f.min, int) && opt(f.rate, qty) && opt(f.from, date), short = (x: any) => text(x) && x.length < 600;
const okAccount = (a: any) => obj(a) && str(a.id) && str(a.name) && ['bank', 'credit', 'prepaid'].includes(a.type) && date(a.startDate) && int(a.opening) && (a.type === 'credit' ? day(a.cutDay) && day(a.dueDay) : opt(a.cutDay, day) && opt(a.dueDay, day)) && opt(a.openingStatement, int) && opt(a.openingPeriod, int) && opt(a.bank, text) && opt(a.no, (l) => list(l, str)) && opt(a.facts, (l) => list(l, okFact));
const km = (x: any) => int(x) && x > 0 && x < 1e7, okTxCar = (c: any) => obj(c) && str(c.id) && CAR_KINDS.includes(c.kind) && opt(c.km, km) && opt(c.litres, (n) => qty(n) && n > 0) && opt(c.full, bool);
const HK = ['gram', 'ceyrek', 'usd', 'eur', 'tl', 'diger'], okHolding = (h: any) => obj(h) && str(h.id) && str(h.name) && HK.includes(h.kind) && Number.isFinite(h.qty) && h.qty > 0 && h.qty <= 1e9;
const okCar = (c: any) => obj(c) && str(c.id) && str(c.name) && opt(c.readings, (l) => list(l, (r) => obj(r) && date(r.date) && km(r.km))) && opt(c.service, (v) => obj(v) && opt(v.km, km) && opt(v.months, (n) => int(n) && n > 0 && n <= 120) && opt(v.lastDate, date) && opt(v.lastKm, km)) && opt(c.dates, (d) => obj(d) && opt(d.inspection, date) && opt(d.traffic, date) && opt(d.casco, date)) && opt(c.mtv, bool);
const okTx = (t: any) => obj(t) && str(t.id) && date(t.date) && ['expense', 'refund', 'income', 'transfer'].includes(t.kind) && text(t.accountId) && opt(t.toAccountId, text) && int(t.amount) && text(t.title) && opt(t.category, text) && opt(t.context, text) && opt(t.source, text) && opt(t.payslip, text) && opt(t.statement, (x) => text(x) && x.includes('|')) && opt(t.reimbursed, bool) && opt(t.installments, (n) => int(n) && n >= 1 && n <= 60) && opt(t.firstCut, date) && opt(t.cut, date) && opt(t.refs, (l) => list(l, short)) && opt(t.card, text) && opt(t.order, text) && opt(t.toward, text) && opt(t.parts, (l) => list(l, (p) => obj(p) && int(p.no) && p.no >= 1 && p.no <= 60 && date(p.cut) && int(p.amount))) && opt(t.discount, int) && opt(t.car, okTxCar) && opt(t.fixed, (f) => obj(f) && str(f.id) && month(f.month)) && opt(t.items, (l) => list(l, (i) => obj(i) && str(i.name) && qty(i.qty) && int(i.total) && ['adet', 'kg', 'lt'].includes(i.unit)));
const okFixed = (f: any) => obj(f) && str(f.id) && str(f.name) && int(f.amount) && day(f.day) && text(f.accountId) && opt(f.category, text) && opt(f.context, text) && date(f.startDate) && opt(f.endMonth, month);
const okSlip = (p: any) => obj(p) && month(p.period) && date(p.calcDate) && ['baseNet', 'overtimeNet', 'legalDeductions', 'netPaid'].every((k) => int(p[k])) && qty(p.overtimeHours) && lines(p.extras) && lines(p.deductions);
const PARTS: [string, (x: any) => boolean, string][] = [['accounts', okAccount, 'id'], ['txs', okTx, 'id'], ['fixed', okFixed, 'id'], ['payslips', okSlip, 'period']];
const SETTINGS: Record<string, (x: any) => boolean> = { mainAccountId: text, mealAccountId: text, theme: (x) => x === 'light' || x === 'dark', lastBackup: date, dismissed: (x) => list(x, text) };
const EXTRA: Record<string, (x: any) => boolean> = { budgets: (x) => dict(x, int), shopping: (x) => list(x, str), aliases: (x) => dict(x, str), holdings: (x) => list(x, okHolding) && unique(x, 'id'), rates: (x) => obj(x) && Object.entries(x).every(([k, v]) => ['gram', 'ceyrek', 'usd', 'eur'].includes(k) && obj(v) && int(v.price) && v.price > 0 && date(v.date)), cars: (x) => list(x, okCar) && unique(x, 'id'), carSkip: (x) => list(x, str), demo: bool };
const unique = (l: any[], k: string) => new Set(l.map((x) => x[k])).size === l.length, good = (x: any, rules: Record<string, (y: any) => boolean>) => Object.entries(rules).every(([k, f]) => opt(x[k], f));
export function validState(x: any): x is State {
  return obj(x) && x.v === 1 && PARTS.every(([k, ok, key]) => list(x[k], ok) && unique(x[k], key)) && obj(x.settings) && good(x.settings, SETTINGS) && dict(x.rules, text) && good(x, EXTRA);
}
/** Birkaç bozuk satır yüzünden bütün kayıtlar kaybolmasın: sağlam olanlar alınır, atılanların sayısı döner. */
export function salvage(x: any): { state: State; dropped: number } | null {
  if (validState(x)) return { state: x, dropped: 0 };
  if (!obj(x) || x.v !== 1) return null;
  let dropped = 0; const y: any = { ...x, settings: obj(x.settings) ? { ...x.settings } : {}, rules: Object.fromEntries(Object.entries(obj(x.rules) ? x.rules : {}).filter(([, v]) => text(v))) };
  for (const [k, ok, key] of PARTS) { const l = Array.isArray(x[k]) ? x[k] : [], seen = new Set(); y[k] = l.filter((r: any) => ok(r) && !seen.has(r[key]) && seen.add(r[key])); dropped += l.length - y[k].length; }
  for (const [o, rules] of [[y.settings, SETTINGS], [y, EXTRA]] as const) for (const [k, f] of Object.entries(rules)) if (!opt(o[k], f)) delete o[k];
  return validState(y) ? { state: y, dropped: Math.max(1, dropped) } : null;
}
/** İki cihazın kayıtlarını birleştirir: bu cihazdaki kalır, yedekte olup burada olmayan eklenir. */
export function mergeStates(a: State, b: State): State {
  if (a.demo) return b;
  const add = <T,>(x: T[], y: T[], key: (t: T) => string) => { const have = new Set(x.map(key)); return [...x, ...y.filter((t) => !have.has(key(t)))]; };
  // Hesaplar iki cihazda ayrı ayrı açıldıysa ad ve türe göre eşlenir.
  const to = new Map(b.accounts.map((y) => [y.id, a.accounts.find((x) => x.id === y.id)?.id ?? a.accounts.find((x) => x.type === y.type && norm(x.name) === norm(y.name))?.id ?? y.id])), id = (x?: string) => (x === undefined ? undefined : to.get(x) ?? x);
  const fixTo = new Map(b.fixed.map((y) => [y.id, a.fixed.find((x) => x.id === y.id)?.id ?? a.fixed.find((x) => norm(x.name) === norm(y.name) && x.accountId === id(y.accountId))?.id ?? y.id]));
  const carTo = new Map((b.cars ?? []).map((y) => [y.id, a.cars?.find((x) => x.id === y.id)?.id ?? a.cars?.find((x) => norm(x.name) === norm(y.name))?.id ?? y.id]));
  const sign = (t: Tx) => `${t.kind}|${t.accountId}|${t.toAccountId ?? ''}|${t.date}|${t.amount}|${norm(t.title)}`, ids = new Set(a.txs.map((t) => t.id)), left = new Map<string, number>();
  const theirs = b.txs.map((t): Tx => ({ ...t, accountId: id(t.accountId)!, toAccountId: id(t.toAccountId), car: t.car && { ...t.car, id: carTo.get(t.car.id) ?? t.car.id }, fixed: t.fixed && { ...t.fixed, id: fixTo.get(t.fixed.id) ?? t.fixed.id }, statement: t.statement && `${id(t.statement.split('|')[0])}|${t.statement.split('|')[1]}` }));
  const shared = new Set(theirs.filter((t) => ids.has(t.id)).map((t) => t.id));
  for (const t of a.txs) if (!shared.has(t.id)) left.set(sign(t), (left.get(sign(t)) ?? 0) + 1);
  const txs = [...a.txs];
  for (const t of theirs) {
    if (ids.has(t.id)) continue;
    const n = left.get(sign(t)) ?? 0; if (n) { left.set(sign(t), n - 1); continue; }
    if (t.fixed && a.txs.some((x) => x.fixed?.id === t.fixed!.id && x.fixed.month === t.fixed!.month)) continue;
    if (t.payslip && a.txs.some((x) => x.kind === 'income' && x.accountId === t.accountId && (x.payslip === t.payslip || (x.amount === t.amount && Math.abs(diffDays(x.date, t.date)) <= 8)))) continue;
    txs.push(t);
  }
  const settings = { ...b.settings, mainAccountId: id(b.settings.mainAccountId), mealAccountId: id(b.settings.mealAccountId), ...a.settings };
  const { demo: _, ...rest } = { ...b, ...a };
  const cars = a.cars || b.cars ? { cars: add(a.cars ?? [], (b.cars ?? []).filter((x) => carTo.get(x.id) === x.id), (c) => c.id), carSkip: [...new Set([...(a.carSkip ?? []), ...(b.carSkip ?? [])])] } : {};
  const savings = a.holdings || b.holdings ? { holdings: add(a.holdings ?? [], b.holdings ?? [], (h) => h.id) } : {};
  const rates = a.rates || b.rates ? { rates: { ...b.rates, ...a.rates } } : {};
  return { ...rest, ...cars, ...savings, ...rates, accounts: add(a.accounts, b.accounts.filter((x) => to.get(x.id) === x.id), (t) => t.id), txs, fixed: add(a.fixed, b.fixed.filter((x) => fixTo.get(x.id) === x.id).map((f) => ({ ...f, accountId: id(f.accountId)! })), (t) => t.id), payslips: add(a.payslips, b.payslips, (p) => p.period), rules: { ...b.rules, ...a.rules }, budgets: { ...b.budgets, ...a.budgets }, aliases: { ...b.aliases, ...a.aliases }, shopping: [...new Set([...(a.shopping ?? []), ...(b.shopping ?? [])])], settings };
}
