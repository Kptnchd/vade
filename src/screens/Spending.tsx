import { useMemo, useRef, useState } from 'react';
import type { State, Tx } from '../domain/types.ts';
import { groupSpending, isSpending, monthTotal, products } from '../domain/insights.ts';
import { norm } from '../domain/ledger.ts';
import { addMonths, dateLabel, dayOf, monthLabel, monthName, monthOf } from '../domain/dates.ts';
import { Card, Empty, HBars, Row, Select, num, tl, tl0 } from '../ui.tsx';
import { Budgets, Flow, Unknowns, WorkExpenses } from './Extras.tsx';

export const MonthPick = ({ month, set, max }: { month: string; set: (m: string) => void; max: string }) => <div className="month"><button className="btn" aria-label="Önceki ay" onClick={() => set(addMonths(month, -1))}>‹</button><b>{monthLabel(month)}</b><button className="btn" aria-label="Sonraki ay" disabled={month >= max} onClick={() => set(addMonths(month, 1))}>›</button></div>;
export function SpendingHero({ s, month, today }: { s: State; month: string; today: string }) {
  const live = month === monthOf(today), day = live ? dayOf(today) : 31, now = monthTotal(s, month), prev = monthTotal(s, addMonths(month, -1), day), d = monthTotal(s, month, day) - prev;
  return <div className="hero wrap"><div><h1>{monthLabel(month)} harcaman</h1><div className="big">{tl0(now)}</div>{prev > 0 && <p>{monthName(addMonths(month, -1))} ayının {live ? `ilk ${day} gününe` : 'tamamına'} göre {tl0(Math.abs(d))} {d >= 0 ? 'fazla' : 'az'}</p>}</div></div>;
}
export function Spending({ s, month, setMonth, today, edit }: { s: State; month: string; setMonth: (m: string) => void; today: string; edit: (t: Tx) => void }) {
  const [q, setQ] = useState(''), [cat, setCat] = useState(''), [acc, setAcc] = useState(''), [n, setN] = useState(60), [wide, setWide] = useState(false), top = useRef<HTMLDivElement>(null);
  const latest = useMemo(() => s.txs.reduce((m, t) => (monthOf(t.date) > m ? monthOf(t.date) : m), monthOf(today)), [s.txs, today]);
  const four = (t: Tx) => (t.card && t.kind !== 'transfer' && (s.accounts.find((a) => a.id === t.accountId)?.no?.length ?? 0) > 1 ? ` ··${t.card}` : '');
  const name = (id?: string) => s.accounts.find((a) => a.id === id)?.name ?? (id ? 'Silinmiş hesap' : 'başka hesap');
  const cats = groupSpending(s, month, (t) => t.category ?? 'Diğer'), prods = products(s, month).slice(0, 10);
  const list = useMemo(() => s.txs.filter((t) => (wide || monthOf(t.date) === month) && (!cat || (isSpending(t) && (t.category ?? 'Diğer') === cat)) && (!acc || t.accountId === acc || t.toAccountId === acc) && (!q || norm(`${t.title} ${(t.items ?? []).map((i) => i.name).join(' ')}`).includes(norm(q)))).sort((a, b) => b.date.localeCompare(a.date)), [s, month, cat, acc, q, wide]);
  return <><MonthPick month={month} set={setMonth} max={latest} />
    <div className="cols"><div className="col" ref={top}>
      <Card title="İşlemler" sub={`${list.length} kayıt`}><div className="g2 filters"><input type="search" aria-label="İşlemlerde ara" placeholder="Mağaza veya ürün ara" value={q} onChange={(e) => setQ(e.target.value)} /><Select label="Hesaba göre süz" value={acc} onChange={setAcc} options={[['', 'Bütün hesaplar'], ...s.accounts.map((a): [string, string] => [a.id, a.name])]} /></div>
        <div className="btns" style={{ marginBottom: 8 }}><label className="check"><input type="checkbox" checked={wide} onChange={(e) => setWide(e.target.checked)} />Bütün aylarda ara</label>{cat && <button className="btn sm" onClick={() => setCat('')}>{cat} ×</button>}</div>
        {(q || cat || acc) && list.length > 0 && <p className="muted" style={{ marginBottom: 6 }}>Bulunan harcama toplamı {tl(list.reduce((n, t) => n + (t.kind === 'expense' ? t.amount : t.kind === 'refund' ? -t.amount : 0), 0))}</p>}
        {list.slice(0, n).map((t) => <Row key={t.id} title={t.title} sub={`${dateLabel(t.date)}${wide ? ` ${t.date.slice(0, 4)}` : ''}, ${t.kind === 'transfer' ? `${name(t.accountId)} → ${name(t.toAccountId)}` : `${name(t.accountId)}${four(t)}`}${isSpending(t) ? `, ${t.category ?? 'Diğer'}` : ''}${(t.installments ?? 1) > 1 ? `, ${t.installments} taksit` : ''}`} value={`${t.kind === 'income' || t.kind === 'refund' ? '+' : ''}${tl(t.amount)}`} onClick={() => edit(t)} />)}
        {list.length > n && <button className="btn" onClick={() => setN(n + 100)}>Daha fazla göster</button>}{!list.length && (q || cat || acc ? <Empty>Aramana uyan kayıt yok. <button className="ghost" onClick={() => { setQ(''); setCat(''); setAcc(''); }}>Süzgeçleri temizle</button></Empty> : <Empty>Bu ay için kayıt yok.</Empty>)}</Card>
      <Flow s={s} today={today} />
      {cats.length > 0 && <Card title="Hesaba göre"><HBars items={groupSpending(s, month, (t) => name(t.accountId))} /></Card>}
    </div><div className="col">
      <Unknowns s={s} />
      <Card title="Nereye gitti">{cats.length ? <HBars items={cats} picked={cat} onPick={(c) => { setCat(c === cat ? '' : c); if (c !== cat) top.current?.scrollIntoView({ block: 'start' }); }} /> : <Empty>Harcama eklenince burada görünür.</Empty>}</Card>
      <Budgets s={s} month={month} today={today} />
      <WorkExpenses s={s} edit={(id) => { const t = s.txs.find((x) => x.id === id); if (t) edit(t); }} />
      <Card title="En çok para verdiğin ürünler" sub="Ürünleri girilmiş fişlerden">{prods.length ? prods.map((p) => <Row key={p.key} title={p.name} sub={`${p.times} alışveriş, ${num(p.qty)} ${p.unit}`} value={tl(p.total)} />) : <Empty>Bir harcamayı açıp fişteki ürünleri eklersen burada sıralanır.</Empty>}</Card>
      {cats.length > 0 && <Card title="Kimin için"><HBars items={groupSpending(s, month, (t) => t.context ?? 'Kişisel')} /></Card>}
    </div></div></>;
}
