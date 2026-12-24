import { useState } from 'react';
import type { State, Tx } from '../domain/types.ts';
import * as L from '../domain/ledger.ts';
import { dateLabel, dayOf, diffDays, monthName, monthOf, monthShort } from '../domain/dates.ts';
import { uid } from '../domain/importer.ts';
import { checklist, dailyAllowance, endingInstallments, usualRemaining } from '../domain/coach.ts';
import { update } from '../store.ts';
import { Bars, Card, DateField, Empty, Field, Legend, Modal, Money, Row, Select, bin, tl, tl0 } from '../ui.tsx';
import { Tips } from './Extras.tsx';

export function OverviewHero({ s, today }: { s: State; today: string }) {
  const f = L.forecast(s, today), day = dailyAllowance(s, today), usual = usualRemaining(s, today), next = L.projection(s, today, 1)[0], soon = f.nextMonth || next.single + next.installment, bank = s.accounts.some((a) => a.type === 'bank');
  if (!bank) return <div className="hero wrap"><div><h1>Ay sonunda elinde kalacak</h1><div className="big sm">Banka hesabını ekle</div><p>Kalan parayı hesaplayabilmem için bakiyeni bilmem gerekiyor.</p></div>{f.due > 0 && <div className="stat">Kalan ödemeler<b>{tl0(-f.due)}</b></div>}</div>;
  return <div className="hero wrap"><div><h1>Ay sonunda elinde kalacak</h1><div className="big">{tl0(f.left)}</div>
    {(usual > 0 || soon > 0) && <p>{usual > 0 && `Alıştığın hesap harcamalarıyla yaklaşık ${tl0(f.left - usual)}. `}{soon > 0 && (f.nextMonth ? `Gelecek ay başında ${tl0(soon)} ekstre ödemen var.` : `Gelecek aya şimdiden ${tl0(soon)} kart borcu birikti.`)}</p>}</div>
    <div className="stat">Bugün hesaplarında<b>{tl0(f.balance)}</b></div><div className="stat">Beklenen gelir<b>{f.income ? `+${tl0(f.income)}` : '0 ₺'}</b></div><div className="stat">Kalan ödemeler<b>{f.due ? tl0(-f.due) : '0 ₺'}</b></div>
    {day && <div className="stat">Hesabından günlük pay<b>{tl0(day.perDay)}</b></div>}</div>;
}
function PayDialog({ s, d, today, onClose }: { s: State; d: L.Due; today: string; onClose: () => void }) {
  const f = s.fixed.find((x) => d.key.startsWith(`${x.id}|`)), banks = s.accounts.filter((a) => a.type === 'bank');
  const [amount, setAmount] = useState<number | null>(d.amount), [date, setDate] = useState(today), [from, setFrom] = useState(d.kind === 'fixed' ? d.accountId : s.settings.mainAccountId ?? banks[0]?.id ?? '');
  const save = () => { if (!amount || amount <= 0 || !from) return;
    const tx: Tx = d.kind === 'card' ? { id: uid(), date, kind: 'transfer', accountId: from, toAccountId: d.accountId, amount, title: d.name, statement: d.key, source: 'manual' } : { id: uid(), date, kind: 'expense', accountId: from, amount, title: f!.name, category: f!.category, context: f!.context, fixed: { id: f!.id, month: d.month! }, source: 'fixed' };
    update((x) => ({ ...x, txs: [...x.txs, tx] }), `${d.name} ödendi olarak işaretlendi`); onClose(); };
  return <Modal title={`${d.name} ödendi mi?`} onClose={onClose}>{d.kind === 'card' && !banks.length ? <Empty>Önce ödemenin çıktığı banka hesabını ekle.</Empty> : <form onSubmit={(e) => { e.preventDefault(); save(); }}>
    <div className="g2"><Field label="Ödediğin tutar" hint={d.kind === 'card' ? 'Bir kısmını ödediysen onu yaz' : undefined}>{(id) => <Money id={id} value={amount} onChange={setAmount} />}</Field><Field label="Ödeme tarihi">{(id) => <DateField id={id} value={date} onChange={setDate} max={today} />}</Field></div>
    <Field label="Nereden ödendi">{(id) => <Select id={id} value={from} onChange={setFrom} options={(d.kind === 'card' ? banks : s.accounts).map((a): [string, string] => [a.id, a.name])} />}</Field>
    <div className="foot"><button className="btn pri" disabled={!amount || amount <= 0}>Ödendi</button></div></form>}</Modal>;
}
export function Overview({ s, today, go, edit }: { s: State; today: string; go: (t: string) => void; edit: (id: string) => void }) {
  const [pay, setPay] = useState<L.Due | null>(null), f = L.forecast(s, today), list = L.dues(s, today), pr = L.projection(s, today), docs = checklist(s, today), ends = endingInstallments(s, today).slice(0, 6);
  const hi = Math.max(1, ...f.days.map((d) => d.balance)), lo = Math.min(0, ...f.days.map((d) => d.balance)), span = hi - lo, every = f.days.length > 20 ? 5 : f.days.length > 14 ? 2 : 1;
  const cards = s.accounts.filter((a) => a.type === 'credit'), pre = s.accounts.filter((a) => a.type === 'prepaid');
  const when = (d: L.Due) => { if (d.done) return 'Ödendi'; const n = diffDays(today, d.date); if (n < 0 && d.kind === 'card' && today <= L.businessDay(d.date)) return 'Hafta sonuna denk geldi, son gün pazartesi'; return n < 0 ? `${-n} gün gecikti` : n === 0 ? 'Bugün' : `${n} gün kaldı`; };
  return <><Tips s={s} today={today} go={go} /><div className="cols"><div className="col">
    <Card title="Sıradaki ödemeler">{list.length ? list.map((d) => <div key={d.key} className={`due${d.done ? ' done' : ''}`}>
      <span className="d">{dayOf(d.date)}<small>{monthShort(monthOf(d.date))}</small></span>
      <span className="n">{d.name}<small className={!d.done && diffDays(today, d.date) <= 2 ? 'late' : ''}>{when(d)}{!d.cash && !d.done ? ', karttan' : ''}{d.estimated ? ', ekstre henüz kesilmedi' : ''}{d.partial ? `, ${tl(d.partial)} ödendi` : ''}{d.min ? `, asgarisi için ${tl(d.min)} gerekiyor` : ''}{d.rolled ? `, asgarisi ödendi; ${tl(d.rolled)} faizle yeni ekstreye geçti` : ''}{d.later && !d.done ? ', gelecek ayın bütçesinden' : ''}</small></span><b>{tl(d.amount)}</b>
      {d.done ? (d.undoTx ? <button className="btn" aria-label={`${d.name}, geri al`} onClick={() => update((x) => ({ ...x, txs: x.txs.filter((t) => t.id !== d.undoTx) }), `${d.name} geri alındı`)}>Geri al</button> : <span />)
        : d.estimated ? <span /> : <button className="btn" aria-label={`${d.name}, ödedim`} onClick={() => setPay(d)}>Ödedim</button>}
    </div>) : <Empty>Bekleyen ödeme yok. Kira ve fatura gibi ödemeleri Hesaplar sayfasından ekleyebilirsin.</Empty>}</Card>
    {s.accounts.some((a) => a.type === 'bank') && <Card title="Ayın kalan günleri" sub="Her gün sonunda banka hesabında olacak para, bin ₺">
      <div className={`days${every > 1 ? ' many' : ''}`} role="img" aria-label={f.days.map((d) => `${dateLabel(d.date)} ${tl0(d.balance)}`).join(', ')}>{f.days.map((d, i) => { const event = d.out || d.in, h = (Math.abs(d.balance) / span) * 100, zero = (-lo / span) * 100; return <div key={d.date}><div className="plot"><span className="b" style={{ height: `${Math.max(1, h)}%`, bottom: `${d.balance < 0 ? zero - h : zero}%`, background: d.balance < 0 ? 'var(--bad)' : d.out ? 'var(--orange)' : d.in ? 'var(--accent)' : 'var(--day)' }} /></div>{every === 1 && <span className="v">{bin(d.balance)}</span>}<span className="n" style={{ fontWeight: event ? 700 : 400 }}>{i % every === 0 || i === f.days.length - 1 ? dayOf(d.date) : '\u00a0'}</span></div>; })}</div>
      <Legend items={[['var(--orange)', 'Ödeme günü'], ['var(--accent)', 'Gelir günü'], ...(lo < 0 ? [['var(--bad)', 'Eksi bakiye'] as [string, string]] : [])]} />
    </Card>}
    <Card title="Önümüzdeki 6 ay" sub="Şimdiden belli olan ödemeler, bin ₺"><Bars label="Önümüzdeki 6 ay, bin ₺" items={pr.map((m) => ({ name: monthShort(m.month), total: bin(m.single + m.installment + m.fixed), segs: [{ v: m.single, c: 'var(--teal)' }, { v: m.installment, c: 'var(--orange)' }, { v: m.fixed, c: 'var(--dark)' }] }))} /><Legend items={[['var(--teal)', 'Tek çekim'], ['var(--orange)', 'Taksit'], ['var(--dark)', 'Sabit ödeme']]} /></Card>
  </div><div className="col">
    <Card title="Kartlar" action={<button className="ghost" onClick={() => go('hesaplar')}>Düzenle</button>}>{cards.length + pre.length ? <>{cards.map((a) => { const st = L.statements(s, a, today), open = L.openPeriod(s, a, today); return <div className="acc" key={a.id}><div><h3>{a.name}</h3><small className="muted">Kesim {dateLabel(open.cut)}</small></div><div className="two"><span>Kesilen ekstre<b>{tl(st.filter((x) => x.closed).reduce((n, x) => n + x.remaining, 0))}</b></span><span>Yeni dönem<b>{tl(open.amount)}</b>{open.carried ? `${tl(open.carried)} önceki borçtan` : ''}</span></div></div>; })}
      {pre.map((a) => <div className="acc" key={a.id}><div><h3>{a.name}</h3></div><div className="two"><span>Kalan bakiye<b>{tl(L.balance(s, a, today))}</b></span></div></div>)}</> : <Empty>Henüz kart yok.</Empty>}</Card>
    {ends.length > 0 && <Card title="Süren taksitler">{ends.map((e) => <Row key={e.id} title={e.title} sub={`${e.left} ödeme kaldı, son ödeme ${monthName(monthOf(e.lastDue))}`} value={tl(e.monthly)} onClick={() => edit(e.id)} />)}</Card>}
    {docs.length > 0 && <Card title="Belgelerin" sub={docs.every((d) => d.done) ? 'Hepsi güncel' : 'Eksikler tamamlanınca hesaplar tam olur'}>{docs.map((d) => <div className="doc" key={d.name}><i className={d.done ? 'ok' : ''} aria-hidden="true">{d.done ? '✓' : ''}</i><span>{d.name}<small>{d.detail}</small></span></div>)}</Card>}
  </div></div>{pay && <PayDialog s={s} d={pay} today={today} onClose={() => setPay(null)} />}</>;
}
