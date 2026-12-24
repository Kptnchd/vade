import type { Account, Fact, State } from './types.ts';
import type { ParsedStatement } from '../parsers/statement.ts';
import { applyPlan, connect, planImport, relink, uid, type PlanRow } from './importer.ts';
import { factsOf, norm } from './ledger.ts';
import { dayOf } from './dates.ts';

export interface BatchDoc { name: string; type: 'credit' | 'bank'; parsed: ParsedStatement }
export interface BatchResult { doc: BatchDoc; account: string; accountId: string; created: boolean; added: number; matched: number; known: number; repeat: boolean; ask: PlanRow[] }
const same = (a?: string[], b?: string[]) => !!a?.some((x) => b?.includes(x));
/** Belgenin hangi hesaba ait olduğu: önce kart/hesap numarası, sonra banka adı. */
export function ownerOf(accounts: Account[], d: BatchDoc): Account | undefined {
  const l = accounts.filter((a) => a.type === d.type), bank = norm(d.parsed.bank ?? '');
  return l.find((a) => same(a.no, d.parsed.cards)) ?? l.filter((a) => !a.no?.length && bank && (norm(a.bank ?? '') === bank || norm(a.name).split(' ').includes(bank))).sort((x, y) => Number(/sanal/.test(norm(x.name))) - Number(/sanal/.test(norm(y.name))) || x.name.length - y.name.length)[0];
}
/** Ekstredeki gerçek borcu, kart numaralarını ve kesim günlerini hesaba işler. */
export function learn(a: Account, d: BatchDoc): Account {
  const p = d.parsed, fact: Fact = d.type === 'credit' ? { cut: p.cutDate!, prev: p.prev!, total: p.total!, due: p.dueDate, min: p.min || undefined, rate: p.rate } : { cut: p.to!, from: p.from, prev: p.opening!, total: p.closing! };
  const old = factsOf(a), keep = d.type === 'credit' ? old.filter((f) => f.cut !== fact.cut) : old.filter((f) => !(f.cut === fact.cut && (f.from ?? '') >= (fact.from ?? ''))), facts = [...keep, fact].sort((x, y) => x.cut.localeCompare(y.cut)), last = facts.at(-1)!;
  const start = d.type === 'credit' ? facts[0].cut : facts.reduce((m, f) => (f.from && f.from < m ? f.from : m), facts[0].from ?? facts[0].cut), out: Account = { ...a, bank: p.bank ?? a.bank, no: [...new Set([...(a.no ?? []), ...(p.cards ?? [])])], facts: facts.slice(-120), startDate: start < a.startDate ? start : a.startDate };
  if (d.type === 'credit') { const cutDay = dayOf(last.cut), dues = facts.filter((f) => f.due && dayOf(f.cut) === cutDay).map((f) => dayOf(f.due!)); Object.assign(out, { cutDay, ...(dues.length ? { dueDay: Math.min(...dues) } : {}) }); }
  return out;
}
/** Doğrulanmış belgeleri eskiden yeniye işler. Hesabı olmayan belge için hesap açılır. */
export function importAll(s0: State, docs: BatchDoc[]): { state: State; results: BatchResult[] } {
  let s = s0; const fresh = new Set<string>(), results: BatchResult[] = [];
  const order = [...docs].sort((a, b) => (a.parsed.cutDate ?? a.parsed.to ?? '').localeCompare(b.parsed.cutDate ?? b.parsed.to ?? '') || a.type.localeCompare(b.type));
  // Önce bütün hesaplar açılır ki aralarındaki ödemeler birbirini bulsun.
  for (const d of order) if (!ownerOf(s.accounts, d)) {
    const p = d.parsed, id = uid(), more = s.accounts.some((a) => a.type === d.type && a.bank === p.bank), base = d.type === 'credit' ? `${p.bank} kredi kartı` : `${p.bank ?? 'Banka'} hesabı`;
    const a: Account = { id, name: more ? `${base} ${p.cards?.[0] ?? ''}`.trim() : base, type: d.type, startDate: d.type === 'credit' ? p.cutDate! : p.from!, opening: d.type === 'credit' ? 0 : p.opening!, bank: p.bank, no: p.cards, ...(d.type === 'credit' ? { cutDay: dayOf(p.cutDate!), dueDay: p.dueDate ? dayOf(p.dueDate) : 11, openingStatement: 0, openingPeriod: 0 } : {}) };
    fresh.add(id); s = { ...s, accounts: [...s.accounts, a], settings: d.type === 'bank' && !s.settings.mainAccountId ? { ...s.settings, mainAccountId: id } : s.settings };
  }
  for (const d of order) { const a = learn(ownerOf(s.accounts, d)!, d); s = { ...s, accounts: s.accounts.map((x) => (x.id === a.id ? a : x)) }; }
  s = connect(s);
  for (const d of order) {
    const a = ownerOf(s.accounts, d)!;
    const rows = planImport(s, a, d.parsed), on = rows.filter((r) => r.include); s = applyPlan(s, rows);
    const known = rows.filter((r) => !r.include && r.note?.startsWith('Zaten') && !r.patch).length;
    results.push({ doc: d, account: a.name, accountId: a.id, created: fresh.delete(a.id), added: on.length, matched: rows.filter((r) => !r.include && r.patch).length, known, repeat: rows.length > 0 && known === rows.length, ask: rows.filter((r) => (!r.include && !r.patch && !r.note?.startsWith('Zaten')) || (r.include && !!r.note && r.tx.kind === 'transfer' && !r.tx.toAccountId) || (r.include && r.row.own && r.tx.kind === 'income' && !s.payslips.some((p) => p.netPaid === r.row.amount))) });
  }
  return { state: s.payslips.length ? relink(s) : s, results };
}
