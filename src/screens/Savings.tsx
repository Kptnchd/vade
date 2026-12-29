import { useState } from 'react';
import type { Holding, HoldingKind, State } from '../domain/types.ts';
import { HOLDING_KINDS, RATED, holdingValue, kindName, rateLabel, savingsTotal, toQty, unitOf } from '../domain/savings.ts';
import { uid } from '../domain/importer.ts';
import { update } from '../store.ts';
import { Card, Confirm, Empty, Field, Modal, Money, Row, Select, num, tl0 } from '../ui.tsx';

function HoldingForm({ s, h, onClose }: { s: State; h?: Holding; onClose: () => void }) {
  const [name, setName] = useState(h?.name ?? ''), [kind, setKind] = useState<HoldingKind>(h?.kind ?? 'gram'), [qty, setQty] = useState(h ? String(h.qty).replace('.', ',') : ''), [err, setErr] = useState('');
  const save = () => {
    if (!name.trim()) return setErr('Bir ad yaz.');
    const q = toQty(qty); if (q === null) return setErr('Miktarı yalnızca sayıyla yaz. Örneğin 12,5');
    const next: Holding = { id: h?.id ?? uid(), name: name.trim(), kind, qty: kind === 'tl' || kind === 'diger' ? Math.round(q * 100) / 100 : q };
    update((x) => ({ ...x, holdings: h ? (x.holdings ?? []).map((y) => (y.id === h.id ? next : y)) : [...(x.holdings ?? []), next] }), h ? 'Birikim güncellendi' : 'Birikim eklendi'); onClose();
  };
  return <Modal title={h ? 'Birikimi düzenle' : 'Birikim ekle'} onClose={onClose}><form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
    <Field label="Ad">{(id) => <input id={id} maxLength={60} value={name} placeholder="Örneğin çeyrek kasa" onChange={(e) => setName(e.target.value)} />}</Field>
    <div className="g2"><Field label="Tür">{(id) => <Select id={id} value={kind} onChange={(v) => setKind(v as HoldingKind)} options={HOLDING_KINDS.map(([k, t]): [string, string] => [k, t])} />}</Field>
      <Field label={`Miktar (${unitOf(kind)})`}>{(id) => <input id={id} inputMode="decimal" value={qty} onChange={(e) => { setQty(e.target.value); setErr(''); }} />}</Field></div>
    {err && <p className="err" role="alert">{err}</p>}
    <div className="foot">{h && <Confirm className="btn bad sp" label="Sil" sure="Evet, sil" onYes={() => { update((x) => ({ ...x, holdings: (x.holdings ?? []).filter((y) => y.id !== h.id) }), `${h.name} silindi`); onClose(); }} />}<button className="btn pri">Kaydet</button></div>
  </form></Modal>;
}
function RatesForm({ s, today, onClose }: { s: State; today: string; onClose: () => void }) {
  const used = RATED.filter((k) => (s.holdings ?? []).some((h) => h.kind === k)), all = RATED;
  const [v, set] = useState<Partial<Record<HoldingKind, number | null>>>(Object.fromEntries(all.map((k) => [k, s.rates?.[k]?.price ?? null])));
  const save = () => {
    const rates = Object.fromEntries(all.flatMap((k) => { const p = v[k]; if (!p) return []; const old = s.rates?.[k]; return [[k, { price: p, date: old && old.price === p ? old.date : today }]]; }));
    update((x) => ({ ...x, rates }), 'Kurlar kaydedildi'); onClose();
  };
  return <Modal title="Kurları güncelle" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); save(); }}>
    <p className="muted">Bugünkü fiyatı yaz. Değişmeyen kur için bir şey yapmana gerek yok. Kur girdiğin gün, yanında görünür.</p>
    {all.map((k) => <Field key={k} label={rateLabel[k]!} hint={used.includes(k) ? undefined : 'Henüz bu türden birikimin yok'}>{(id) => <Money id={id} value={v[k] ?? null} onChange={(x) => set({ ...v, [k]: x })} label={rateLabel[k]} />}</Field>)}
    <div className="foot"><button className="btn pri">Kaydet</button></div>
  </form></Modal>;
}
export function Savings({ s, today }: { s: State; today: string }) {
  const [form, setForm] = useState<Holding | 'new' | null>(null), [rates, setRates] = useState(false), list = s.holdings ?? [], { total, missing } = savingsTotal(s);
  return <Card title="Birikim" sub="Altın, döviz ve nakit. Girdiğin kurla TL karşılığını gösterir." action={<button className="ghost" onClick={() => setForm('new')}>Ekle</button>}>
    {list.length ? list.map((h) => { const v = holdingValue(s, h); return <Row key={h.id} title={h.name} sub={`${kindName(h.kind)}, ${num(h.qty)} ${unitOf(h.kind)}${v === undefined ? ', kuru girilmedi' : ''}`} value={v === undefined ? '–' : tl0(v)} onClick={() => setForm(h)} />; }) : <Empty>Altın, döviz veya nakdini ekle. Kurları girince TL toplamını görürsün.</Empty>}
    {list.length > 0 && <Row strong title="Toplam" value={tl0(total)} />}
    {missing > 0 && <p className="muted" style={{ marginTop: 6 }}>{missing} kalemin kuru girilmediği için toplama katılmadı.</p>}
    {list.some((h) => RATED.includes(h.kind)) && <div className="btns" style={{ marginTop: 12 }}><button className="btn" onClick={() => setRates(true)}>Kurları güncelle</button></div>}
    {form && <HoldingForm s={s} h={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    {rates && <RatesForm s={s} today={today} onClose={() => setRates(false)} />}
  </Card>;
}
