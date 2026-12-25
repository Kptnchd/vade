import { useState } from 'react';
import type { Car, CarKind, State, Tx } from '../domain/types.ts';
import { carByKind, carDues, carSuggestions, carTotal, carTxs, categoryOf, consumption, costPerKm, dueLevel, dueText, fuelLitres, kmConflict, kmText, readings, removeCar } from '../domain/car.ts';
import { addMonths, dateIn, dateLabel, monthOf, monthShort } from '../domain/dates.ts';
import { uid } from '../domain/importer.ts';
import { replaceAll, update } from '../store.ts';
import { Bars, Card, Confirm, DateField, Empty, Field, HBars, Modal, Row, bin, num, tl, tl0 } from '../ui.tsx';

export type Preset = Partial<Tx>;
const f1 = (n: number) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
const yearAgo = (today: string) => dateIn(addMonths(monthOf(today), -11), 1);
/** Noktalı ya da noktasız tam sayı; okunamazsa null */
export const toKm = (x: string) => { const n = x.trim().replace(/[.\s]/g, ''); return /^\d{1,7}$/.test(n) && Number(n) > 0 ? Number(n) : null; };
const full = (d: string) => `${dateLabel(d)} ${d.slice(0, 4)}`;

export function VehicleHero({ s, car, today }: { s: State; car?: Car; today: string }) {
  if (!car) return <div className="hero wrap"><div><h1>Araç</h1><div className="big sm">Aracını ekle</div><p>Yakıt, bakım, sigorta ve muayeneni tek yerden izle.</p></div></div>;
  const m = monthOf(today), use = consumption(s, car), per = costPerKm(s, car);
  return <div className="hero wrap"><div><h1>{car.name}, bu ay</h1><div className="big">{tl0(carTotal(s, car.id, `${m}-01`, today))}</div></div>
    <div className="stat">Son 12 ay<b>{tl0(carTotal(s, car.id, yearAgo(today), today))}</b></div>
    <div className="stat">100 km’de yakıt<b>{use.avg ? `${f1(use.avg)} lt` : '–'}</b></div><div className="stat">Km başına masraf<b>{per ? tl(Math.round(per.perKm)) : '–'}</b></div></div>;
}
/** İsteğe bağlı tarih: boş bırakılabilir */
function OptDate({ label, hint, value, onChange }: { label: string; hint?: string; value?: string; onChange: (v?: string) => void }) {
  return <Field label={label} hint={hint}>{(id) => <input id={id} type="date" min="2000-01-01" max="2099-12-31" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} />}</Field>;
}
function CarForm({ s, c, today, onClose }: { s: State; c?: Car; today: string; onClose: () => void }) {
  const v0 = c?.service, [name, setName] = useState(c?.name ?? ''), [km, setKm] = useState(''), [err, setErr] = useState('');
  const [dates, setDates] = useState(c?.dates ?? {}), [mtv, setMtv] = useState(c?.mtv ?? true), t = (n?: number) => (n ? num(n) : '');
  const [every, setEvery] = useState(t(v0?.km)), [months, setMonths] = useState(t(v0?.months)), [lastDate, setLastDate] = useState(v0?.lastDate), [lastKm, setLastKm] = useState(t(v0?.lastKm));
  const save = () => {
    if (!name.trim()) return setErr('Araca bir ad yaz.');
    const bad = [km, every, lastKm].some((x) => x.trim() && toKm(x) === null) || (months.trim() && !(Number(months) >= 1 && Number(months) <= 120 && Number.isInteger(Number(months))));
    if (bad) return setErr('Kilometre ve ay alanlarına yalnızca sayı yaz.');
    if (lastDate && lastDate > today) return setErr('Son bakım tarihi ileri bir gün olamaz.');
    if (lastKm.trim() && !lastDate) return setErr('Son bakımın tarihini de yaz.');
    const now = toKm(km); if (now && toKm(lastKm) && now < toKm(lastKm)!) return setErr('Son bakım kilometresi bugünkünden büyük olamaz.');
    const car: Car = { ...c, id: c?.id ?? uid(), name: name.trim(), dates, mtv, service: { km: toKm(every) ?? undefined, months: Number(months) || undefined, lastDate, lastKm: toKm(lastKm) ?? undefined }, readings: now ? [...(c?.readings ?? []), { date: today, km: now }] : c?.readings };
    update((x) => ({ ...x, cars: c ? x.cars!.map((y) => (y.id === c.id ? car : y)) : [...(x.cars ?? []), car] }), c ? 'Araç güncellendi' : 'Araç eklendi'); onClose();
  };
  return <Modal title={c ? 'Aracı düzenle' : 'Araç ekle'} onClose={onClose}><form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
    <Field label="Ad" hint="Marka model ya da takma ad. Plaka yazman gerekmez.">{(id) => <input id={id} maxLength={60} value={name} placeholder="Örneğin Bizim araba" onChange={(e) => setName(e.target.value)} />}</Field>
    {!c && <Field label="Bugünkü kilometre" hint="Bilmiyorsan boş bırak, sonra girersin.">{(id) => <input id={id} inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} />}</Field>}
    <h3>Bitiş tarihleri</h3><p className="muted">Yaklaşınca Özet’te hatırlatırım. Bilmediğini boş bırak.</p>
    <div className="g2"><OptDate label="Muayene" value={dates.inspection} onChange={(x) => setDates({ ...dates, inspection: x })} /><OptDate label="Trafik sigortası" value={dates.traffic} onChange={(x) => setDates({ ...dates, traffic: x })} /></div>
    <div className="g2"><OptDate label="Kasko" value={dates.casco} onChange={(x) => setDates({ ...dates, casco: x })} /></div>
    <label className="check"><input type="checkbox" checked={mtv} onChange={(e) => setMtv(e.target.checked)} />MTV’yi ocak ve temmuzda hatırlat</label>
    <h3>Periyodik bakım</h3><p className="muted">Aralık aracının kullanım kılavuzunda yazar. Hangisi önce dolarsa onu söylerim.</p>
    <div className="g2"><Field label="Kaç km’de bir">{(id) => <input id={id} inputMode="numeric" value={every} onChange={(e) => setEvery(e.target.value)} />}</Field><Field label="Kaç ayda bir">{(id) => <input id={id} inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />}</Field></div>
    <div className="g2"><OptDate label="Son bakım tarihi" value={lastDate} onChange={setLastDate} /><Field label="Son bakım km">{(id) => <input id={id} inputMode="numeric" value={lastKm} onChange={(e) => setLastKm(e.target.value)} />}</Field></div>
    {err && <p className="err" role="alert">{err}</p>}
    <div className="foot">{c && <Confirm className="btn bad sp" label="Sil" sure="Aracı sil, masraflar kalsın" onYes={() => { replaceAll((x) => removeCar(x, c.id), `${c.name} silindi, harcamaların duruyor`); onClose(); }} />}<button className="btn pri">Kaydet</button></div>
  </form></Modal>;
}
function KmForm({ s, c, today, onClose }: { s: State; c: Car; today: string; onClose: () => void }) {
  const [km, setKm] = useState(''), [date, setDate] = useState(today), [err, setErr] = useState('');
  const save = () => { const n = toKm(km); if (!n) return setErr('Kilometreyi yaz.'); const x = kmConflict(readings(s, c), date, n); if (x) return setErr(`${full(x.date)} kaydı ${kmText(x.km)}. Bununla çelişiyor, kontrol et.`);
    update((y) => ({ ...y, cars: y.cars!.map((z) => (z.id === c.id ? { ...z, readings: [...(z.readings ?? []).filter((r) => r.date !== date), { date, km: n }] } : z)) }), 'Kilometre kaydedildi'); onClose(); };
  return <Modal title="Kilometre gir" onClose={onClose}><form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}><div className="g2"><Field label="Kilometre">{(id) => <input id={id} inputMode="numeric" value={km} onChange={(e) => { setKm(e.target.value); setErr(''); }} />}</Field><Field label="Tarih">{(id) => <DateField id={id} max={today} value={date} onChange={setDate} />}</Field></div>{err && <p className="err" role="alert">{err}</p>}<div className="foot"><button className="btn pri">Kaydet</button></div></form></Modal>;
}
function Suggest({ s, car, today }: { s: State; car: Car; today: string }) {
  const [n, setN] = useState(6), l = carSuggestions(s, today); if (!l.length) return null;
  const put = (x: State, list: { tx: Tx; kind: CarKind }[]): State => { const m = new Map(list.map((i) => [i.tx.id, i.kind])); return { ...x, txs: x.txs.map((t) => (m.has(t.id) ? { ...t, car: { id: car.id, kind: m.get(t.id)!, ...(fuelLitres(t) ? { litres: fuelLitres(t) } : {}) } } : t)) }; };
  return <Card title="Bunlar aracın için mi?" sub={`Kayıtlı harcamalarında ${l.length} tane buldum`} action={l.length > 1 ? <button className="ghost" onClick={() => update((x) => put(x, l), `${l.length} harcama araca eklendi`)}>Hepsini ekle</button> : undefined}>
    {l.slice(0, n).map(({ tx, kind }) => <div className="line" key={tx.id}><span className="row"><span className="row-t">{tx.title}<small>{kind}, {dateLabel(tx.date)}</small></span><span className="row-v">{tl(tx.amount)}</span></span><button className="btn sm" aria-label={`${tx.title}, araca ekle`} onClick={() => update((x) => put(x, [{ tx, kind }]), `${tx.title} araca eklendi`)}>Ekle</button><button className="ghost x" aria-label={`${tx.title}, araca ait değil`} onClick={() => update((x) => ({ ...x, carSkip: [...(x.carSkip ?? []), tx.id] }), 'Araca ait değil')}>×</button></div>)}
    {l.length > n && <button className="ghost" onClick={() => setN(n + 20)}>{l.length - n} tane daha</button>}</Card>;
}
export function Vehicle({ s, car, pick, today, add, edit }: { s: State; car?: Car; pick: (id: string) => void; today: string; add: (p: Preset) => void; edit: (id: string) => void }) {
  const [form, setForm] = useState<'new' | 'edit' | null>(null), [km, setKm] = useState(false), [n, setN] = useState(10);
  if (!car) return <><Card title="Aracın yok"><Empty>Aracını eklersen yakıt tüketimini, km başına masrafını, bakım, muayene ve sigorta tarihlerini burada görürsün. Ekstrelerindeki akaryakıt harcamalarını da kendim bulurum.</Empty><div className="btns" style={{ marginTop: 12 }}><button className="btn pri" onClick={() => setForm('new')}>Araç ekle</button></div></Card>{form && <CarForm s={s} today={today} onClose={() => setForm(null)} />}</>;
  const list = carTxs(s, car.id), dues = carDues(s, car, today), kinds = carByKind(s, car.id, yearAgo(today), today), last = readings(s, car).at(-1), use = consumption(s, car);
  const months = Array.from({ length: 6 }, (_, i) => addMonths(monthOf(today), i - 5)).map((m) => { const all = carByKind(s, car.id, `${m}-01`, dateIn(m, 31)), fuel = all.find((x) => x.name === 'Yakıt')?.amount ?? 0, sum = all.reduce((x, y) => x + y.amount, 0); return { name: monthShort(m), total: bin(sum), segs: [{ v: sum - fuel, c: 'var(--teal)' }, { v: fuel, c: 'var(--orange)' }] }; });
  const start = (kind: CarKind, title: string) => add({ title, category: categoryOf(kind), car: { id: car.id, kind } });
  return <><div className="btns">{s.accounts.length > 0 && <><button className="btn pri" onClick={() => start('Yakıt', 'Akaryakıt')}>Yakıt ekle</button><button className="btn" onClick={() => start('Bakım', '')}>Masraf ekle</button></>}<button className="btn" onClick={() => setKm(true)}>Kilometre gir</button></div>
    {!s.accounts.length && <div className="note"><span>Yakıt ve bakım girebilmek için önce Hesaplar sayfasından ödediğin hesabı veya kartı ekle.</span></div>}
    {s.cars!.length > 1 && <div className="seg" role="group" aria-label="Araç">{s.cars!.map((c) => <button key={c.id} aria-pressed={c.id === car.id} onClick={() => pick(c.id)}>{c.name}</button>)}</div>}
    <div className="cols"><div className="col"><Suggest s={s} car={car} today={today} />
      <Card title="Aylık masraf" sub="Son 6 ay, bin ₺"><Bars label="Aylık araç masrafı, bin ₺" items={months} /><div className="legend"><span><i style={{ background: 'var(--orange)' }} />Yakıt</span><span><i style={{ background: 'var(--teal)' }} />Diğer masraflar</span></div></Card>
      <Card title="Kayıtlar">{list.length ? list.slice(0, n).map((t) => <Row key={t.id} title={t.title} sub={[t.car!.kind, full(t.date), t.car!.km && kmText(t.car!.km), t.car!.litres && `${num(t.car!.litres)} lt, litresi ${tl(Math.round(t.amount / t.car!.litres))}`].filter(Boolean).join(', ')} value={tl(t.kind === 'refund' ? -t.amount : t.amount)} onClick={() => edit(t.id)} />) : <Empty>Henüz araç masrafı yok.</Empty>}{list.length > n && <button className="ghost" onClick={() => setN(n + 30)}>{list.length - n} kayıt daha</button>}</Card>
    </div><div className="col">
      <Card title="Yaklaşanlar" action={<button className="ghost" onClick={() => setForm('edit')}>Düzenle</button>}>{dues.map((d) => <Row key={d.key} title={d.name} sub={d.date ? full(d.date) : undefined} value={<span className={dueLevel(d) ? 'warnt' : ''}>{dueText(d).split(', ').map((x) => <span key={x} style={{ display: 'block' }}>{x}</span>)}</span>} />)}{!dues.some((d) => !d.key.startsWith('mtv')) && <Empty>Muayene, sigorta ve bakım bilgilerini yaz, zamanı gelince hatırlatayım.</Empty>}</Card>
      <Card title="Yakıt ve kilometre"><Row title="Son kilometre" sub={last ? full(last.date) : undefined} value={last ? kmText(last.km) : '–'} /><Row title="Ortalama tüketim" sub={use.km ? `${kmText(use.km)} üzerinden, 100 km’de` : undefined} value={use.avg ? `${f1(use.avg)} lt` : '–'} />{use.last !== undefined && <Row title="Son depo" sub="100 km’de" value={`${f1(use.last)} lt`} />}{!use.avg && <Empty>Tüketimi hesaplamam için iki kez depoyu doldurup litreyi ve kilometreyi yaz.</Empty>}</Card>
      {kinds.length > 0 && <Card title="Nereye gitti?" sub="Son 12 ay"><HBars items={kinds} /></Card>}
      <button className="ghost" onClick={() => setForm('new')}>Başka araç ekle</button>
    </div></div>{form && <CarForm s={s} c={form === 'edit' ? car : undefined} today={today} onClose={() => setForm(null)} />}{km && <KmForm s={s} c={car} today={today} onClose={() => setKm(false)} />}</>;
}
