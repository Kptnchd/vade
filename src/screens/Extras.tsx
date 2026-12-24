import { useMemo, useState } from 'react';
import type { Fixed, State } from '../domain/types.ts';
import { CATEGORIES } from '../domain/types.ts';
import { basket, budgets, monthFlows, recurring, reimbursable, regularIncome, tips, whatIf } from '../domain/coach.ts';
import { products, type Product } from '../domain/insights.ts';
import { norm } from '../domain/ledger.ts';
import { dateLabel, monthLabel, monthOf, monthShort } from '../domain/dates.ts';
import { update } from '../store.ts';
import { Bars, Card, Empty, Field, Legend, Modal, Money, Row, Select, bin, tl, tl0 } from '../ui.tsx';

export const dismiss = (id: string) => update((x) => ({ ...x, settings: { ...x.settings, dismissed: [...(x.settings.dismissed ?? []), id].slice(-200) } }), 'Uyarı gizlendi');
export function Tips({ s, today, go }: { s: State; today: string; go: (t: string) => void }) {
  const list = tips(s, today, tl0); if (!list.length) return null;
  return <section className="tips" aria-label="Dikkatini çekebilecekler">{list.map((t) => <div key={t.id} className={`tip ${t.tone}`}><span>{t.text}</span><span className="tip-a">{t.go && <button className="ghost" onClick={() => go(t.go!)}>Bak</button>}<button className="ghost x" aria-label="Bu uyarıyı gizle" onClick={() => dismiss(t.id)}>×</button></span></div>)}</section>;
}

/** Almadan önce dene */
export function WhatIf({ s, today, onClose }: { s: State; today: string; onClose: () => void }) {
  const usable = s.accounts.filter((a) => a.type !== 'prepaid');
  const [amount, setAmount] = useState<number | null>(null), [n, setN] = useState('1'), [acc, setAcc] = useState(usable.find((a) => a.type === 'credit')?.id ?? usable[0]?.id ?? '');
  const a = s.accounts.find((x) => x.id === acc), r = useMemo(() => (a && amount && amount > 0 ? whatIf(s, a, amount, Number(n), today) : null), [s, a, amount, n, today]);
  const income = regularIncome(s), sum = (m: { single: number; installment: number; fixed: number }) => m.single + m.installment + m.fixed;
  return <Modal title="Alırsam ne olur?" ask={false} onClose={onClose}><div className="form"><p className="muted">Hiçbir şey kaydedilmez, yalnızca etkisini görürsün.</p>
    <Field label="Tutar">{(id) => <Money id={id} value={amount} onChange={setAmount} />}</Field>
    <div className="g2"><Field label="Nereden">{(id) => <Select id={id} value={acc} onChange={setAcc} options={usable.map((x): [string, string] => [x.id, x.name])} />}</Field>{a?.type === 'credit' && <Field label="Taksit">{(id) => <Select id={id} value={n} onChange={setN} options={[1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 18, 24, 36].map((i): [string, string] => [String(i), i === 1 ? 'Tek çekim' : `${i} taksit`])} />}</Field>}</div>
    {r && a && <div aria-live="polite" className="form"><div className="two">{a.type === 'credit' && <span>İlk ödeme<b>{dateLabel(r.firstDue)}</b></span>}<span>{a.type === 'credit' && Number(n) > 1 ? 'Aylık taksit' : 'Tutar'}<b>{tl(r.monthly)}</b></span><span>Ay sonunda kalan<b>{tl0(r.left)}</b>{r.left !== r.leftBefore ? `Şimdi ${tl0(r.leftBefore)}` : 'Bu ay değişmiyor'}</span></div>
      <Bars label="Aylık ödeme yükün, bin ₺" items={r.after.map((m, i) => ({ name: monthShort(m.month), total: bin(sum(m)), segs: [{ v: sum(m) - sum(r.before[i]), c: 'var(--orange)' }, { v: sum(r.before[i]), c: 'var(--dark)' }] }))} /><Legend items={[['var(--dark)', 'Belli olan ödemeler'], ['var(--orange)', 'Bu alışveriş']]} />
      {r.left < 0 && <p className="err">Bu alışverişle ay sonunda eksiye düşersin.</p>}{r.tight && <p className="err">{monthLabel(r.tight)} ayında ödemelerin düzenli gelirinin %70’ini geçiyor.</p>}{!r.tight && r.left >= 0 && income > 0 && <p>En yoğun ayda ödemelerinin düzenli gelirine oranı: %{Math.round((Math.max(...r.after.map(sum)) / income) * 100)}.</p>}</div>}
  </div></Modal>;
}

export function Budgets({ s, month, today }: { s: State; month: string; today: string }) {
  const [edit, setEdit] = useState(false), list = budgets(s, month, today);
  return <Card title="Bütçe" sub={list.length ? undefined : 'Kategoriye aylık sınır koy, yaklaşınca uyarayım'} action={<button className="ghost" onClick={() => setEdit(true)}>{list.length ? 'Düzenle' : 'Bütçe koy'}</button>}>
    {list.length > 0 && <div className="hbars">{list.map((b) => <div key={b.category}><span className="hb-l"><span>{b.category}</span><b>{tl0(b.spent)} / {tl0(b.limit)}</b></span><span className="hb-t"><span className={b.spent > b.limit ? 'over' : b.pace > b.limit ? 'near' : ''} style={{ width: `${Math.min(100, Math.max(0, (b.spent / b.limit) * 100))}%` }} /></span><small className="muted">{b.spent > b.limit ? `${tl0(b.spent - b.limit)} aşıldı` : `${tl0(b.limit - b.spent)} kaldı`}</small></div>)}</div>}
    {edit && <BudgetForm s={s} onClose={() => setEdit(false)} />}</Card>;
}
function BudgetForm({ s, onClose }: { s: State; onClose: () => void }) {
  const [v, set] = useState<Record<string, number>>(s.budgets ?? {});
  return <Modal title="Aylık bütçe" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); update((x) => ({ ...x, budgets: Object.fromEntries(Object.entries(v).filter(([, n]) => n > 0)) }), 'Bütçe kaydedildi'); onClose(); }}><p className="muted">Sınır istemediğin kategoriyi boş bırak.</p>{CATEGORIES.map((c) => <div className="budget" key={c}><label htmlFor={`b-${c}`}>{c}</label><div><Money id={`b-${c}`} value={v[c] || null} onChange={(n) => set((x) => ({ ...x, [c]: n ?? 0 }))} /></div></div>)}<div className="foot"><button className="btn pri">Kaydet</button></div></form></Modal>;
}

export function Flow({ s, today }: { s: State; today: string }) {
  const f = monthFlows(s, today); if (f.filter((m) => m.income || m.spending).length < 2) return null;
  const max = Math.max(1, ...f.flatMap((m) => [m.income, m.spending]));
  return <Card title="Gelir ve harcama" sub="Son 6 ay, bin ₺"><div className="pairs" role="img" aria-label={f.map((m) => `${monthShort(m.month)} gelir ${bin(m.income)}, harcama ${bin(m.spending)}`).join('; ')}>{f.map((m) => <div key={m.month}><div className="pair"><span style={{ height: Math.max(0, (m.income / max) * 120), background: 'var(--accent)' }}><i>{m.income ? bin(m.income) : ''}</i></span><span style={{ height: Math.max(0, (m.spending / max) * 120), background: 'var(--orange)' }}><i>{m.spending > 0 ? bin(m.spending) : ''}</i></span></div><small>{monthShort(m.month)}</small></div>)}</div><Legend items={[['var(--accent)', 'Gelir'], ['var(--orange)', 'Harcama']]} /></Card>;
}

export function WorkExpenses({ s, edit }: { s: State; edit: (id: string) => void }) {
  const l = reimbursable(s); if (!l.length) return null;
  return <Card title="İşten geri alacakların" sub="Kimin için bölümü İş olan harcamalar" action={<button className="ghost" onClick={() => { const ids = new Set(l.map((t) => t.id)); update((x) => ({ ...x, txs: x.txs.map((t) => (ids.has(t.id) ? { ...t, reimbursed: true } : t)) }), 'Hepsi geri alındı olarak işaretlendi'); }}>Hepsini aldım</button>}>
    {l.slice(0, 8).map((t) => <div className="line" key={t.id}><button className="row" onClick={() => edit(t.id)}><span className="row-t">{t.title}<small>{dateLabel(t.date)}</small></span><span className="row-v">{tl(t.amount)}</span></button><button className="btn sm" aria-label={`${t.title}, geri aldım`} onClick={() => update((x) => ({ ...x, txs: x.txs.map((y) => (y.id === t.id ? { ...y, reimbursed: true } : y)) }), `${t.title} geri alındı`)}>Aldım</button></div>)}
    <Row strong title={`Toplam${l.length > 8 ? ` (${l.length} kayıt)` : ''}`} value={tl(l.reduce((n, t) => n + t.amount, 0))} /></Card>;
}

export function RecurringHints({ s, today, add }: { s: State; today: string; add: (f: Omit<Fixed, 'id'>) => void }) {
  const l = recurring(s, today); if (!l.length) return null;
  return <div className="hint"><h3>Düzenli çekildiğini fark ettiklerim</h3>{l.slice(0, 5).map((r) => <div className="line" key={r.title + r.accountId}><span className="row"><span className="row-t">{r.title}<small>{r.months} aydır, ayın {r.day}. günü civarı</small></span><span className="row-v">{tl(r.amount)}</span></span><button className="btn sm" onClick={() => add({ name: r.title, amount: r.amount, day: r.day, accountId: r.accountId, category: r.category, context: 'Ev', startDate: today })}>Ekle</button><button className="ghost x" aria-label={`${r.title} önerisini gizle`} onClick={() => dismiss(`tekrar:${norm(r.title)}|${r.accountId}`)}>×</button></div>)}</div>;
}

export function PriceLine({ p }: { p: Product }) {
  if (p.points.length < 2) return null;
  const W = 320, H = 96, xs = p.points.map((x) => Date.parse(x.date)), ys = p.points.map((x) => x.unitPrice), a = Math.min(...xs), b = Math.max(...xs), lo = Math.min(...ys), hi = Math.max(...ys);
  const X = (v: number) => 8 + ((v - a) / (b - a || 1)) * (W - 16), Y = (v: number) => H - 12 - ((v - lo) / (hi - lo || 1)) * (H - 30);
  return <svg viewBox={`0 0 ${W} ${H}`} className="spark" role="img" aria-label={`Fiyat ${tl(Math.round(ys[0]))} iken ${tl(Math.round(ys.at(-1)!))} oldu`}><polyline points={p.points.map((_, i) => `${X(xs[i])},${Y(ys[i])}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" />{p.points.map((_, i) => <circle key={i} cx={X(xs[i])} cy={Y(ys[i])} r="4" fill="var(--accent)" />)}</svg>;
}
export const toggleShopping = (key: string) => update((x) => { const l = x.shopping ?? []; return { ...x, shopping: l.includes(key) ? l.filter((k) => k !== key) : [...l, key] }; });
export function Shopping({ s }: { s: State }) {
  const keys = s.shopping ?? [], all = products(s), list = all.filter((p) => keys.includes(p.key)), st = basket(s, keys).slice(0, 5);
  const cheapest = (p: Product) => [...new Map(p.points.map((x) => [x.store, x])).values()].sort((a, b) => a.unitPrice - b.unitPrice)[0];
  return <Card title="Alışveriş listesi" sub="Kendi fişlerindeki son fiyatlarla" action={list.length ? <button className="ghost" onClick={() => update((x) => ({ ...x, shopping: [] }), 'Liste boşaltıldı')}>Boşalt</button> : undefined}>{list.length ? <>{list.map((p) => { const c = cheapest(p); return <div className="line" key={p.key}><span className="row"><span className="row-t">{p.name}<small>En ucuzu {c.store}, {dateLabel(c.date)}</small></span><span className="row-v">{tl(Math.round(c.unitPrice))} / {p.unit}</span></span><button className="ghost x" aria-label={`${p.name}, listeden çıkar`} onClick={() => toggleShopping(p.key)}>×</button></div>; })}
    {st.length > 0 && <><h3 style={{ margin: '16px 0 4px' }}>Mağazaya göre sepet</h3>{st.map((x, i) => <Row key={x.store} strong={i === 0} title={x.store} sub={x.missing.length ? `${x.found} ürün, fiyatı bilinmeyen: ${x.missing.join(', ')}` : 'Bütün liste'} value={tl(x.total)} />)}</>}</> : <Empty>Ürün listesinden birini açıp buraya ekle. Hangi mağazada daha ucuza aldığını göstereyim.</Empty>}</Card>;
}

/** Kategorisi bilinmeyen satıcılar. Bir kez seçilince geçmiş ve gelecek bütün kayıtlarına uygulanır. */
export function Unknowns({ s, limit = 6 }: { s: State; limit?: number }) {
  const [n, setN] = useState(limit), m = new Map<string, { title: string; total: number; times: number; last: string }>();
  for (const t of s.txs) if ((t.kind === 'expense' || t.kind === 'refund') && t.source === 'statement' && (t.category ?? 'Diğer') === 'Diğer' && !Object.hasOwn(s.rules, norm(t.title))) { const k = norm(t.title), e = m.get(k) ?? { title: t.title, total: 0, times: 0, last: '' }; e.total += t.kind === 'refund' ? -t.amount : t.amount; e.times++; if (t.date > e.last) e.last = t.date; m.set(k, e); }
  const l = [...m].sort((a, b) => b[1].total - a[1].total); if (!l.length) return null;
  const pick = (k: string, title: string, c: string) => update((x) => ({ ...x, rules: { ...x.rules, [k]: c }, txs: x.txs.map((t) => ((t.kind === 'expense' || t.kind === 'refund') && norm(t.title) === k && (t.category ?? 'Diğer') === 'Diğer' ? { ...t, category: c } : t)) }), `${title}: ${c}`);
  return <Card title="Bu satıcılar ne?" sub="Bir kez seç, geçmişine ve sonrakilere uygulansın">{l.slice(0, n).map(([k, e]) => <div className="who" key={k}><span className="row-t">{e.title}<small>{e.times > 1 ? `${e.times} kez, ` : ''}{tl(e.total)}, son {dateLabel(e.last)}</small></span><Select label={`${e.title} kategorisi`} value="" onChange={(c) => c && pick(k, e.title, c)} options={[['', 'Seç'], ...CATEGORIES.map((c): [string, string] => [c, c])]} /></div>)}{l.length > n && <button className="ghost" onClick={() => setN(n + 20)}>{l.length - n} satıcı daha</button>}</Card>;
}
