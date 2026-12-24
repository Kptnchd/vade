import { useState } from 'react';
import type { State } from '../domain/types.ts';
import { priceChanges, products } from '../domain/insights.ts';
import { norm } from '../domain/ledger.ts';
import { dateLabel, monthLabel, monthOf } from '../domain/dates.ts';
import { update } from '../store.ts';
import { Card, Empty, Field, Modal, Row, Select, num, pct, tl } from '../ui.tsx';
import { PriceLine, Shopping, toggleShopping } from './Extras.tsx';
/** Fişte başka adla geçen aynı ürünü birleştirir. */
function Merge({ s, p, onDone }: { s: State; p: { key: string; name: string; unit: string }; onDone: (k: string) => void }) {
  const mine = Object.entries(s.aliases ?? {}).filter(([, v]) => v === p.key).map(([k]) => k), others = products(s).filter((x) => x.unit === p.unit && x.key !== p.key).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  return <div className="form" style={{ marginTop: 16 }}>{others.length > 0 && <Field label="Bu ürün fişte başka adla da geçiyorsa" hint="Seçersen iki ürün tek ürün olarak izlenir.">{(id) => <Select id={id} value="" onChange={(k) => { if (!k) return; update((x) => ({ ...x, aliases: { ...Object.fromEntries(Object.entries(x.aliases ?? {}).map(([a, b]) => [a, b === k ? p.key : b])), [k]: p.key } }), 'Ürünler birleştirildi'); onDone(p.key); }} options={[['', 'Aynı ürünü seç'], ...others.map((x): [string, string] => [x.key, x.name])]} />}</Field>}{mine.length > 0 && <button className="btn" onClick={() => update((x) => ({ ...x, aliases: Object.fromEntries(Object.entries(x.aliases ?? {}).filter(([, v]) => v !== p.key)) }), 'Birleştirme kaldırıldı')}>{mine.length} birleştirmeyi kaldır</button>}</div>;
}
const rnd = (n: number) => tl(Math.round(n));
export function PricesHero({ s }: { s: State }) {
  const { index, items } = priceChanges(s);
  return <div className="hero wrap"><div><h1>Senin enflasyonun</h1><div className="big">{index === null ? 'Veri yok' : pct(index)}</div><p>{index === null ? 'Aynı ürünü farklı aylarda aldığında, ödediğin fiyat farkı burada hesaplanır.' : `${items.filter((i) => !i.suspicious).length} üründe ilk ve son alış fiyatının farkı. En çok para verdiğin ürünler daha ağır sayılır.`}</p></div></div>;
}
export function Prices({ s }: { s: State }) {
  const [q, setQ] = useState(''), [open, setOpen] = useState('');
  const ch = priceChanges(s).items, all = products(s).filter((p) => !q || norm(p.name).includes(norm(q))), p = all.find((x) => x.key === open);
  return <><div className="cols"><div className="col"><Card title="Fiyatı değişenler">{ch.length ? ch.map((c) => <Row key={c.product.key} title={c.product.name} sub={c.suspicious ? 'Fiyat farkı 3 katı aşıyor, miktarı yanlış girilmiş olabilir' : `${monthLabel(monthOf(c.fromDate))} ${rnd(c.from)}, ${monthLabel(monthOf(c.toDate))} ${rnd(c.to)} / ${c.product.unit}${c.cheapest ? `. Daha ucuzu: ${c.cheapest.store}, ${rnd(c.cheapest.unitPrice)}` : ''}`} value={c.suspicious ? 'Kontrol et' : pct(c.pct)} onClick={() => setOpen(c.product.key)} />) : <Empty>Karşılaştırma için bir ürünün en az iki farklı ayda alınmış olması gerekir.</Empty>}</Card><Card title="Bütün ürünler" sub={`${all.length} ürün`}><input type="search" aria-label="Ürün ara" placeholder="Ürün ara" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 10 }} />{all.slice(0, 80).map((x) => <Row key={x.key} title={x.name} sub={`Son fiyat ${rnd(x.points.at(-1)!.unitPrice)} / ${x.unit}`} value={tl(x.total)} onClick={() => setOpen(x.key)} />)}{!all.length && <Empty>{q ? 'Aramana uyan ürün yok.' : 'Fişlerini yükledikçe ürünlerin burada birikir.'}</Empty>}</Card></div><div className="col"><Shopping s={s} /></div></div>
    {p && <Modal title={p.name} ask={false} onClose={() => setOpen('')}><p style={{ marginBottom: 10 }}>Toplam {tl(p.total)}, {num(p.qty)} {p.unit}</p><PriceLine p={p} /><div className="btns" style={{ marginBottom: 12 }}><button className="btn" aria-pressed={(s.shopping ?? []).includes(p.key)} onClick={() => toggleShopping(p.key)}>{(s.shopping ?? []).includes(p.key) ? 'Listeden çıkar' : 'Alışveriş listesine ekle'}</button></div>{[...p.points].reverse().map((x, i) => <Row key={i} title={x.store} sub={`${dateLabel(x.date)} ${x.date.slice(0, 4)}`} value={`${rnd(x.unitPrice)} / ${p.unit}`} />)}<Merge s={s} p={p} onDone={setOpen} /></Modal>}</>;
}
