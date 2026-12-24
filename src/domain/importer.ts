import type { Account, PayslipRecord, State, Tx } from './types.ts';
import type { ParsedStatement, Row } from '../parsers/statement.ts';
import type { Payslip } from '../parsers/payslip.ts';
import { cutFor, mealAmount, norm, shiftCut, statements } from './ledger.ts';
import { addMonths, dateIn, dateLabel, diffDays, monthOf } from './dates.ts';
import { guessCategory } from './insights.ts';

export const uid = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
/** patch: satır yeni kayıt açmaz, var olan kaydı günceller. */
export interface PlanRow { tx: Tx; row: Row; include: boolean; note?: string; patch?: { id: string; set: Partial<Tx> } }

const GENERIC = new Set(['kart', 'karti', 'kredi', 'banka', 'bankasi', 'hesap', 'hesabi']);
/** Metinde adı geçen hesabı bulur. Kararsız kalırsa undefined döner. */
export function pickAccount(text: string, accounts: Account[]): string | undefined {
  const n = ` ${norm(text)} `;
  const hits = accounts.flatMap((a) => {
    const w = norm(a.name).split(' ').filter((x) => x.length > 1 && !GENERIC.has(x));
    if (!w.length || !w.every((x) => n.includes(` ${x}`))) return [];
    return [{ id: a.id, words: w.length, type: Number(/ kredi /.test(n) && a.type === 'credit') + Number(/ (banka|bankasi|hesap|hesabi) /.test(n) && !/ kredi /.test(n) && a.type === 'bank'), at: Math.max(...w.map((x) => n.lastIndexOf(` ${x}`))) }];
  }).sort((a, b) => b.words - a.words || b.type - a.type || b.at - a.at);
  const [x, y] = hits;
  return x && (!y || x.words !== y.words || x.type !== y.type || x.at !== y.at) ? x.id : undefined;
}
const alike = (a: string, b: string) => { const w = (s: string) => norm(s).split(' ').filter((x) => x.length >= 4), y = w(b); return norm(a) === norm(b) || w(a).some((x) => y.some((z) => x.startsWith(z.slice(0, 5)) || z.startsWith(x.slice(0, 5)))); };
const tl2 = (k: number) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2 })} ₺`;
const gap = (a: string, b: string) => Math.abs(diffDays(a, b));
const months = (a: string, b: string) => Math.abs((Number(a.slice(0, 4)) - Number(b.slice(0, 4))) * 12 + Number(a.slice(5, 7)) - Number(b.slice(5, 7)));

export function planImport(s: State, a: Account, parsed: ParsedStatement): PlanRow[] {
  const used = new Set<string>(), usedFixed = new Set<string>(), cards = s.accounts.filter((x) => x.type === 'credit'), nameOf = (id?: string) => s.accounts.find((x) => x.id === id)?.name ?? 'silinmiş hesap';
  const period = parsed.cutDate ? cutFor(a, parsed.cutDate) : parsed.rows.length ? cutFor(a, parsed.rows.reduce((m, r) => (r.date > m ? r.date : m), '')) : '';
  const free = (f: (x: Tx) => boolean) => s.txs.find((x) => !used.has(x.id) && f(x));
  const near = (d: string, l: Tx[]) => [...l].sort((x, y) => gap(x.date, d) - gap(y.date, d))[0];
  const cut = a.type === 'credit' && parsed.exact ? parsed.cutDate : undefined, seen = new Map(s.txs.flatMap((t) => (t.refs ?? []).map((r): [string, Tx] => [r, t])));
  // Belgede izi olan kayıt başka bir belge satırıdır; aynı hesabın yeni satırı onunla eşleşmez.
  const taken = (x: Tx) => !!row0?.ref && !!x.refs?.length; let row0: Row | undefined;
  return parsed.rows.map((row): PlanRow => {
    row0 = row;
    const base = { id: uid(), date: row.date, title: row.title, source: 'statement' as const, ...(row.ref ? { refs: [row.ref] } : {}), ...(row.card ? { card: row.card } : {}), ...(row.order ? { order: row.order } : {}), ...(cut ? { cut } : {}) };
    const take = (x: Tx, tx: Tx, note: string, more?: Partial<Tx>): PlanRow => { used.add(x.id); const set: Partial<Tx> = { ...(row.ref && !x.refs?.includes(row.ref) ? { refs: [...(x.refs ?? []), row.ref], ...(row.card && !x.card ? { card: row.card } : {}), ...(cut && !row.installment ? { cut } : {}) } : {}), ...more }; return { tx, row, include: false, note, patch: Object.keys(set).length ? { id: x.id, set } : undefined }; };
    const again = row.ref ? seen.get(row.ref) : undefined;
    if (again) return { tx: { ...base, kind: again.kind, accountId: again.accountId, toAccountId: again.toAccountId, amount: row.amount, category: again.category }, row, include: false, note: `Zaten kayıtlı: ${again.title}, ${dateLabel(again.date)}` };
    const known = (x: Tx) => `Zaten kayıtlı: ${x.title}, ${dateLabel(x.date)}`;

    /* Kart ödemesi */
    const cardWords = a.type === 'bank' && row.kind === 'expense' && (/kart/.test(norm(row.title)) || /\bkk\b/.test(norm(row.title))) && /odeme|borc|tahsil/.test(norm(row.title)) && !/ile alisveris|banka karti/.test(norm(row.title));
    const ownCard = a.type === 'bank' && row.kind === 'expense' && row.own ? cards.filter((c) => c.bank && norm(row.own!).startsWith(norm(c.bank))) : [];
    // Kendi hesabına giden para harcama değildir; karşı hesap sonradan eklenince bağlanır.
    if (row.kind === 'payment' || cardWords || (a.type === 'bank' && row.kind === 'expense' && row.own)) {
      const main = s.settings.mainAccountId ?? '', fromCard = a.type === 'credit';
      let to = fromCard ? a.id : ownCard.length === 1 ? ownCard[0].id : row.own ? '' : row.toCard ? cards.find((c) => c.no?.includes(row.toCard!))?.id ?? '' : pickAccount(row.title, cards) ?? (cards.length === 1 ? cards[0].id : '');
      const all = s.txs.filter((x) => !used.has(x.id) && x.kind === 'transfer' && !(row.ref && x.refs?.length && (fromCard ? x.cut : !x.cut || x.refs.length > 1)) && x.amount === row.amount && (to ? x.toAccountId === to : cards.some((c) => c.id === x.toAccountId)) && gap(x.date, row.date) <= (x.statement ? 15 : 5));
      const hit = near(row.date, all);
      if (!to && !hit && !row.own && !row.toCard) { const fit = cards.filter((c) => statements(s, c, row.date).some((st) => st.closed && (st.remaining === row.amount || st.amount === row.amount))); if (fit.length === 1) to = fit[0].id; }
      const tx: Tx = { ...base, ...(row.ref && (to || hit?.toAccountId) ? { title: 'Kart ödemesi' } : {}), kind: 'transfer', accountId: fromCard ? main : a.id, toAccountId: to || hit?.toAccountId || '', amount: row.amount };
      if (hit) return take(hit, tx, known(hit), { ...(hit.statement && hit.date !== row.date ? { date: row.date } : {}), ...(!fromCard && hit.accountId !== a.id ? { accountId: a.id } : {}) });
      if (row.ref && (!tx.accountId || !to)) return { tx: { ...tx, ...(to ? {} : { toward: row.toCard || norm(row.own ?? '') }) }, row, include: true, note: to ? undefined : row.toCard || /^\S*qnb|ziraat|garanti|akbank|is bank|yapi|vakif|halk/.test(norm(row.own ?? '')) ? 'Karşı hesap henüz yok. Ekstresini yükleyince kendiliğinden bağlanır' : undefined };
      if (!tx.accountId) return { tx, row, include: false, note: 'Önce banka hesabı ekle' };
      if (!to) return { tx, row, include: false, note: 'Hangi kartın ödemesi? Seçip işaretle' };
      return { tx, row, include: true, note: row.date === a.startDate ? 'Açılış günü: girdiğin tutara dahilse işareti kaldır' : undefined };
    }

    /* Gelir */
    if (row.kind === 'income') {
      const tx: Tx = { ...base, kind: 'income', accountId: a.id, amount: row.amount };
      const pay = near(row.date, s.txs.filter((x) => !used.has(x.id) && x.payslip && x.accountId === a.id && gap(x.date, row.date) <= 8 && (x.amount === row.amount || (!s.payslips.some((p) => p.period === x.payslip) && x.amount >= row.amount * 0.6 && x.amount <= row.amount * 1.4))));
      if (pay) return take(pay, tx, known(pay), pay.amount !== row.amount ? { amount: row.amount, date: row.date } : undefined);
      const x = near(row.date, s.txs.filter((y) => !used.has(y.id) && !taken(y) && y.amount === row.amount && ((y.kind === 'income' && y.accountId === a.id) || (y.kind === 'transfer' && y.toAccountId === a.id)) && (y.source === 'statement' ? y.date === row.date : gap(y.date, row.date) <= 3)));
      return x ? take(x, tx, known(x)) : { tx, row, include: true, note: row.own ? 'Kendi hesabından gelmiş. Maaşınsa bordronu yükle, kendiliğinden bağlanır' : row.sure ? undefined : 'Tutarı ve türü kontrol et' };
    }

    /* Harcama ve iade */
    const tx: Tx = { ...base, kind: row.kind, accountId: a.id, amount: row.amount, category: Object.hasOwn(s.rules, norm(row.title)) ? s.rules[norm(row.title)] : row.hint ?? guessCategory(s, row.title), context: 'Kişisel' };
    // İptalin mağazası yazmaz: aynı tutardaki son alışverişten bulunur.
    if (row.kind === 'refund' && /^İptal edilen/.test(row.title)) { const same = (l: { date: string; amount: number; title: string }[]) => l.filter((x) => x.amount === row.amount && x.date <= row.date && gap(x.date, row.date) <= 15).sort((x, y) => y.date.localeCompare(x.date))[0]; const o = same(parsed.rows.filter((x) => x.kind === 'expense')) ?? same(s.txs.filter((x) => x.kind === 'expense' && x.accountId === a.id)); if (o) Object.assign(tx, { title: `${o.title} (iptal)`, category: guessCategory(s, o.title) }); }
    if (row.installment) {
      const { no, total } = row.installment, first = shiftCut(a, period, 1 - no);
      delete tx.cut;
      if (cut) {
        const part = { no, cut, amount: row.amount }, whole = (parts: { no: number; amount: number }[]) => row.whole ?? parts.reduce((n, p) => n + p.amount, 0) + (total - parts.length) * [...parts].sort((x, y) => x.no - y.no).at(-1)!.amount;
        Object.assign(tx, { amount: whole([part]), installments: total, firstCut: first, parts: [part], date: row.date > first ? first : row.date });
        // Aynı alışverişin önceki ya da sonraki taksidi: sipariş kodu, yoksa mağaza, tutar ve taksit sırası
        const chain = s.txs.filter((x) => x.kind === 'expense' && x.accountId === a.id && x.installments === total && x.parts?.length && !used.has(x.id) && !x.parts.some((p) => p.no === no) && Math.abs(x.parts[0].amount - row.amount) <= (row.order && row.order === x.order ? Math.max(total, row.amount * 0.01) : total) && (row.order && x.order ? row.order === x.order : norm(x.title) === norm(row.title)) && x.parts.every((p) => Math.abs((Number(cut.slice(0, 4)) - Number(p.cut.slice(0, 4))) * 12 + Number(cut.slice(5, 7)) - Number(p.cut.slice(5, 7)) - (no - p.no)) <= 1 && (p.no < no ? p.cut < cut : p.cut > cut)));
        const x = chain.sort((p, q) => Number(q.card === row.card) - Number(p.card === row.card) || gap(p.date, row.date) - gap(q.date, row.date))[0];
        if (x) { const parts = [...x.parts!, part].sort((p, q) => p.no - q.no); return take(x, tx, `${no}. taksit, ${x.title} kaydına işlenecek`, { parts, amount: whole(parts), ...(no < x.parts![0].no ? { firstCut: first, date: tx.date < x.date ? tx.date : x.date } : {}) }); }
        const mineToo = free((y) => y.kind === 'expense' && !y.refs?.length && ((y.installments === total && y.accountId === a.id && Math.abs(Math.trunc(y.amount / total) - row.amount) <= total) || ((y.installments ?? 1) === 1 && Math.abs(y.amount - tx.amount) <= total && (y.accountId === a.id || !!y.items || alike(y.title, row.title)))) && (gap(y.date, row.date) <= 5 || (alike(y.title, row.title) && months(y.firstCut ?? cutFor(a, y.date), first) <= 1)));
        if (mineToo) return take(mineToo, tx, `${mineToo.title} kaydına işlenecek`, { installments: total, firstCut: first, parts: [part], accountId: a.id });
        return { tx, row, include: true, note: no > 1 && !row.whole ? `${no}. taksitten başlıyor, önceki taksitleri yüklü değil` : undefined };
      }
      Object.assign(tx, { amount: row.amount * total, installments: total, firstCut: first, date: row.date > first ? first : row.date });
      const same = (x: Tx) => Math.abs(Math.trunc(x.amount / total) - row.amount) <= total;
      const plan = free((x) => x.kind === 'expense' && x.accountId === a.id && x.installments === total && same(x) && ((norm(x.title) === norm(row.title) || (x.source !== 'statement' && alike(x.title, row.title))) ? gap(x.date, row.date) <= 3 || months(x.firstCut ?? cutFor(a, x.date), first) === 0 : gap(x.date, row.date) <= 3 && x.source !== 'statement'));
      if (plan) return take(plan, tx, known(plan), plan.firstCut === first ? undefined : { firstCut: first });
      const whole = free((x) => x.kind === 'expense' && (x.installments ?? 1) === 1 && Math.abs(x.amount - tx.amount) <= total && gap(x.date, row.date) <= 5 && (x.accountId === a.id || !!x.items || alike(x.title, row.title)) && x.source !== 'statement');
      if (whole) return take(whole, tx, `${whole.title} kaydı ${total} taksitli olarak güncellenecek`, { installments: total, firstCut: first, accountId: a.id });
      return { tx, row, include: true, note: row.sure ? (no > 1 ? `Bu taksit ve kalan ${total - no} taksit izlenecek` : undefined) : 'Tutarı ve türü kontrol et' };
    }
    const mine = s.txs.filter((x) => !used.has(x.id) && !taken(x) && x.kind === tx.kind && x.amount === tx.amount && (x.installments ?? 1) === 1);
    const hit = near(row.date, mine.filter((x) => x.accountId === a.id && (x.fixed ? gap(x.date, row.date) <= 15 : x.source === 'statement' ? x.date === row.date && (!!row.ref || norm(x.title) === norm(row.title)) : gap(x.date, row.date) <= 3)));
    if (hit) return take(hit, tx, known(hit), hit.fixed && hit.date !== row.date ? { date: row.date } : undefined);
    const other = near(row.date, mine.filter((x) => x.accountId !== a.id && x.source === 'manual' && gap(x.date, row.date) <= 3));
    if (other && (other.items || alike(other.title, row.title))) return take(other, tx, `${other.title} kaydı ${nameOf(other.accountId)} yerine bu hesaba taşınacak`, { accountId: a.id });
    if (tx.kind === 'expense') for (const f of s.fixed) if (f.accountId === a.id && alike(f.name, row.title)) {
      const paid = free((x) => x.fixed?.id === f.id && x.source === 'fixed' && gap(x.date, row.date) <= 15 && Math.abs(x.amount - row.amount) <= x.amount * 0.4);
      if (paid) return take(paid, tx, `${f.name} kaydının tutarı ${tl2(row.amount)} olarak düzeltilecek`, { amount: row.amount, date: row.date });
    }
    if (tx.kind === 'expense') for (const f of s.fixed) for (const m of [addMonths(monthOf(row.date), -1), monthOf(row.date), addMonths(monthOf(row.date), 1)]) {
      const key = `${f.id}|${m}`, d = dateIn(m, f.day), named = alike(f.name, row.title);
      if (f.accountId !== a.id || usedFixed.has(key) || d < f.startDate || (f.endMonth && m > f.endMonth) || gap(d, row.date) > (named ? 12 : 6) || Math.abs(row.amount - f.amount) > f.amount * (named ? 0.4 : 0.02) || s.txs.some((x) => x.fixed?.id === f.id && x.fixed.month === m)) continue;
      usedFixed.add(key); return { tx: { ...tx, category: f.category, context: f.context, fixed: { id: f.id, month: m } }, row, include: true, note: `${f.name} ödemesi olarak işaretlenecek` };
    }
    const twin = mine.find((x) => gap(x.date, row.date) <= 3 && !used.has(x.id));
    const note = row.date === a.startDate ? 'Açılış günü: girdiğin tutara dahilse işareti kaldır' : twin ? `Aynı tutarda kayıt var: ${twin.title}, ${nameOf(twin.accountId)}` : row.sure ? undefined : 'Tutarı ve türü kontrol et';
    return { tx, row, include: true, note };
  });
}
/** Karşı hesabı bilinmeyen ödemeleri, hesap sonradan açılınca yerine bağlar. */
export function connect(s: State): State {
  const main = s.settings.mainAccountId, cards = s.accounts.filter((a) => a.type === 'credit');
  return { ...s, txs: s.txs.map((t) => {
    if (t.kind !== 'transfer' || (t.accountId && t.toAccountId)) return t;
    const w = t.toward, fit = !t.toAccountId && w ? cards.filter((c) => c.no?.includes(w) || (c.bank && w.startsWith(norm(c.bank)))) : [];
    return fit.length === 1 ? { ...t, toAccountId: fit[0].id, toward: undefined, title: 'Kart ödemesi' } : !t.accountId && main ? { ...t, accountId: main } : t;
  }) };
}
export const applyPlan = (s: State, rows: PlanRow[]): State => {
  const patch = new Map(rows.filter((r) => !r.include && r.patch).map((r) => [r.patch!.id, r.patch!.set]));
  return { ...s, txs: [...s.txs.map((t) => (patch.has(t.id) ? { ...t, ...patch.get(t.id) } : t)), ...rows.filter((r) => r.include).map((r) => r.tx)] };
};

export function toRecord(p: Payslip): PayslipRecord {
  const o = p.overtime;
  return { period: p.period, calcDate: p.calcDate, baseNet: p.baseNet, overtimeHours: o.weekendHours + o.weekdayHours + o.otherHours, overtimeNet: o.net, extras: p.extras, deductions: p.privateDeductions, legalDeductions: p.legalDeductions, netPaid: p.netPaid, verified: p.verified };
}
/** Bordroyu kaldırır. Ekstreden gelen banka satırı silinmez, yalnızca bağı çözülür. */
export const dropPayslip = (s: State, period: string): State => ({ ...s, payslips: s.payslips.filter((x) => x.period !== period), txs: s.txs.flatMap((t) => (t.payslip !== period ? [t] : t.source === 'payslip' ? [] : [{ ...t, payslip: undefined }])) });
/** Hesap eklenince ya da seçim değişince bordro kayıtları doğru hesaba yerleşir. */
export const relink = (s: State): State => s.payslips.reduce(applyPayslip, connect(s));
/** Aynı dönemin bordrosu yeniden yüklenirse eskisinin yerine geçer. */
export function applyPayslip(s0: State, p: PayslipRecord): State {
  const pre = s0.accounts.filter((a) => a.type === 'prepaid');
  // Tek yemek kartı varsa kendiliğinden seçilir; kullanıcı "Seçilmedi" dediyse ('' saklanır) dokunulmaz.
  const s = s0.settings.mealAccountId === undefined && pre.length === 1 && mealAmount(p) ? { ...s0, settings: { ...s0.settings, mealAccountId: pre[0].id } } : s0;
  const txs = dropPayslip(s, p.period).txs;
  const add = (accountId: string | undefined, amount: number, title: string) => {
    if (!accountId || !amount || !s.accounts.some((a) => a.id === accountId)) return;
    const have = txs.findIndex((t) => t.kind === 'income' && !t.payslip && t.accountId === accountId && t.amount === amount && gap(t.date, p.calcDate) <= 8);
    if (have >= 0) { txs[have] = { ...txs[have], payslip: p.period, ...(/^Kendi hesab/.test(txs[have].title) ? { title } : {}) }; return; } // ekstreden gelen maaş bordroya bağlanır
    txs.push({ id: uid(), date: p.calcDate, kind: 'income', accountId, amount, title, payslip: p.period, source: 'payslip' });
  };
  add(s.settings.mainAccountId, p.netPaid, 'Maaş');
  add(s.settings.mealAccountId, mealAmount(p), 'Yemek kartı yüklemesi');
  return { ...s, txs, payslips: [...s.payslips.filter((x) => x.period !== p.period), p] };
}

/** Hesabı ve harcamalarını siler. Başka hesapla arasındaki aktarımlar kalır, öbür hesabın bakiyesi değişmez. */
export function removeAccount(s: State, id: string): State {
  const alive = (x?: string) => !!x && x !== id && s.accounts.some((a) => a.id === x);
  const settings = { ...s.settings }; if (settings.mainAccountId === id) delete settings.mainAccountId; if (settings.mealAccountId === id) delete settings.mealAccountId;
  return { ...s, settings, accounts: s.accounts.filter((a) => a.id !== id), fixed: s.fixed.filter((f) => f.accountId !== id), txs: s.txs.filter((t) => (t.kind === 'transfer' ? alive(t.accountId) || alive(t.toAccountId) : t.accountId !== id)) };
}
