import { useState } from 'react';
import type { Item, State, Tx, Unit } from '../domain/types.ts';
import { CAR_KINDS, CATEGORIES, CONTEXTS, type CarKind } from '../domain/types.ts';
import { carFor, categoryOf, kmConflict, kmText, readings } from '../domain/car.ts';
import { toKm } from './Vehicle.tsx';
import { findSimilar, guessCategory, itemsTotal } from '../domain/insights.ts';
import { norm } from '../domain/ledger.ts';
import { dateLabel } from '../domain/dates.ts';
import { uid } from '../domain/importer.ts';
import { update } from '../store.ts';
import { DateField, Field, Modal, Money, Select, num, tl } from '../ui.tsx';

type Draft = { key: number; name: string; qty: string; unit: string; total: number | null };
/** Gram ve mililitre, kilogram ve litreye çevrilerek saklanır. */
const UNITS: Record<string, [Unit, number]> = { adet: ['adet', 1], kg: ['kg', 1], gr: ['kg', 1000], lt: ['lt', 1], ml: ['lt', 1000] };
const toNum = (s: string) => { const n = Number(s.trim().replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
let k = 0;
export function TxForm({ s, tx, draft, preset, match, note, step, today, onClose, quit }: { s: State; tx?: Tx; draft?: Tx; preset?: Partial<Tx>; match?: Tx; note?: string; step?: string; today: string; onClose: (saved?: boolean) => void; quit?: () => void }) {
  const [v, set] = useState<Tx>(tx ?? (draft && { ...draft, car: carFor(s, draft) }) ?? { id: uid(), date: today, kind: 'expense', accountId: [...s.txs].reverse().find((t) => t.kind === 'expense' && t.source === 'manual' && s.accounts.some((a) => a.id === t.accountId))?.accountId ?? s.accounts.find((a) => a.type === 'credit')?.id ?? s.accounts[0].id, amount: 0, title: '', category: 'Diğer', context: 'Kişisel', installments: 1, source: 'manual', ...preset });
  const [car, setCar] = useState(v.car), [kmIn, setKmText] = useState(car?.km ? num(car.km) : ''), [litres, setLitres] = useState(car?.litres ? num(car.litres).replace('.', '') : ''), [carSet, setCarSet] = useState(!!tx || !!preset?.car);
  const [items, setItems] = useState<Draft[]>(((tx ?? draft)?.items ?? []).map((i) => ({ key: k++, name: i.name, qty: num(i.qty).replace('.', ''), unit: i.unit, total: i.total })));
  const [catSet, setCatSet] = useState(!!tx || !!draft || !!preset?.category), [force, setForce] = useState(false), [err, setErr] = useState(''), [open, setOpen] = useState(!(tx ?? draft)?.items?.length);
  const up = (p: Partial<Tx>) => { set({ ...v, ...p }); setForce(false); setErr(''); };
  const acc = s.accounts.find((a) => a.id === v.accountId), spend = v.kind === 'expense' || v.kind === 'refund';
  const sum = itemsTotal(items.map((i) => ({ name: '', qty: 1, unit: 'adet' as Unit, total: i.total ?? 0 })), v.discount ?? 0), diff = items.length ? sum - v.amount : 0;
  const similar = tx || !v.amount ? undefined : match && match.amount === v.amount && match.accountId === v.accountId ? match : findSimilar(s, v);
  const parsed = (): Item[] | null => { const out: Item[] = []; for (const i of items) { const q = toNum(i.qty); if (!i.name.trim() || q === null || !i.total || i.total <= 0) return null; const [unit, d] = UNITS[i.unit]; out.push({ name: i.name.trim(), qty: q / d, unit, total: i.total }); } return out; };
  const setKind = (kind: Tx['kind']) => { const ok = kind === 'expense' || kind === 'refund' || acc?.type !== 'credit'; up({ kind, ...(ok ? {} : { accountId: s.settings.mainAccountId ?? s.accounts.find((a) => a.type === 'bank')?.id ?? s.accounts.find((a) => a.type === 'prepaid')?.id ?? '' }) }); };
  const [all, setAll] = useState(false), siblings = spend && v.title.trim() ? s.txs.filter((t) => t.id !== v.id && (t.kind === 'expense' || t.kind === 'refund') && norm(t.title) === norm(v.title) && ((t.category ?? 'Diğer') !== (v.category ?? 'Diğer') || (t.context ?? 'Kişisel') !== v.context)).length : 0;
  const save = (attach?: Tx, merge = false) => {
    const list = spend ? parsed() : [];
    if (v.amount <= 0) return setErr('Tutarı yaz.'); if (!v.title.trim()) return setErr('Açıklama yaz.');
    if (!v.accountId || !acc) return setErr('Hesabı seç.');
    if (list === null) return setErr('Her ürünün adı, miktarı ve tutarı dolu olmalı.');
    if (v.kind === 'transfer' && (!v.toAccountId || v.toAccountId === v.accountId)) return setErr('Paranın gideceği farklı bir hesap seç.');
    if (!force && diff !== 0 && list.length) { setForce(true); return setErr(`Ürünlerin toplamı ${tl(Math.abs(diff))} ${diff > 0 ? 'fazla' : 'eksik'}. Doğruysa yeniden kaydet.`); }
    let link: Tx['car'];
    if (spend && car) {
      const km = kmIn.trim() ? toKm(kmIn) : undefined, lt = car.kind === 'Yakıt' && litres.trim() ? toNum(litres) : undefined, own = s.cars?.find((c) => c.id === car.id);
      if (km === null) return setErr('Kilometreyi yalnızca sayıyla yaz.'); if (lt === null) return setErr('Litreyi 42,5 biçiminde yaz.');
      const clash = km && own ? kmConflict(readings({ ...s, txs: s.txs.filter((y) => y.id !== v.id && y.id !== attach?.id) }, own), v.date, km) : undefined;
      if (clash) return setErr(`Kilometre, ${dateLabel(clash.date)} tarihli ${kmText(clash.km)} kaydıyla çelişiyor. Kontrol et.`);
      link = { id: car.id, kind: car.kind, km, litres: lt, full: car.kind === 'Yakıt' && car.full ? true : undefined };
    }
    const t: Tx = { ...v, car: link, reimbursed: v.context === 'İş' ? v.reimbursed : undefined, title: v.title.trim(), items: list.length ? list : undefined, discount: list.length && v.discount ? v.discount : undefined, installments: v.kind === 'expense' && acc?.type === 'credit' ? v.installments : 1, category: spend ? v.category : undefined, context: spend ? v.context : undefined, toAccountId: v.kind === 'transfer' ? v.toAccountId : undefined };
    if (tx && (tx.date !== t.date || tx.accountId !== t.accountId)) delete t.firstCut;
    update((x) => { const rules = spend && t.category !== guessCategory(x, t.title) ? { ...x.rules, [norm(t.title)]: t.category! } : x.rules;
      return { ...x, rules, txs: attach ? x.txs.map((y) => (y.id === attach.id ? { ...y, items: merge ? [...(y.items ?? []), ...(t.items ?? [])] : t.items ?? y.items, discount: t.discount ?? y.discount, car: t.car ?? y.car, category: t.category, context: t.context } : y)) : (tx && x.txs.some((y) => y.id === tx.id) ? x.txs.map((y) => (y.id === tx.id ? t : y)) : [...x.txs, t]).map((y) => (all && spend && y.id !== t.id && (y.kind === 'expense' || y.kind === 'refund') && norm(y.title) === norm(t.title) ? { ...y, category: t.category, context: t.context } : y)) }; }, attach ? 'Kayıtlı işleme eklendi' : tx ? 'İşlem güncellendi' : 'İşlem eklendi');
    onClose(true);
  };
  const setItem = (key: number, p: Partial<Draft>) => { setItems(items.map((i) => (i.key === key ? { ...i, ...p } : i))); setForce(false); setErr(''); };
  return <Modal title={tx ? 'İşlemi düzenle' : draft ? `Fişi kontrol et${step ?? ''}` : 'İşlem ekle'} onClose={() => (quit ? quit() : onClose())} ask={quit ? true : undefined} askText={quit ? 'Kalan fişler kaydedilmedi.' : undefined}>{note && <div className="note w" style={{ marginBottom: 12 }}><span>{note}</span></div>}<form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
    {similar && <div className="note w"><span>{similar.items?.length ? 'Bu fiş zaten eklenmiş olabilir' : 'Bu harcama kayıtlı olabilir'}: {similar.title}, {dateLabel(similar.date)}, {tl(similar.amount)}. {items.length > 0 && !similar.items?.length ? 'Ona eklersen ürünler o kayda işlenir, harcama iki kez sayılmaz.' : similar.items?.length && items.length > 0 ? 'Fişin ikinci fotoğrafıysa ürünleri ona kat.' : ''}</span></div>}
    <div className="seg" role="group" aria-label="İşlem türü">{([['expense', 'Harcama'], ['refund', 'İade'], ['income', 'Gelir'], ['transfer', 'Aktarım']] as const).map(([key, t]) => <button type="button" key={key} aria-pressed={v.kind === key} onClick={() => setKind(key)}>{t}</button>)}</div>
    <div className="g2"><Field label="Tutar">{(id) => <Money id={id} value={v.amount || null} onChange={(x) => up({ amount: x ?? 0 })} />}</Field><Field label="Tarih">{(id) => <DateField id={id} value={v.date} onChange={(d) => up({ date: d })} />}</Field></div>
    <Field label={spend ? 'Mağaza veya açıklama' : 'Açıklama'}>{(id) => <><input id={id} list={`${id}l`} maxLength={160} value={v.title} onChange={(e) => { up({ title: e.target.value, ...(catSet ? {} : { category: guessCategory(s, e.target.value) }) }); if (!carSet) setCar(carFor(s, { title: e.target.value })); }} /><datalist id={`${id}l`}>{[...new Set(s.txs.map((t) => t.title))].slice(-200).map((t) => <option key={t} value={t} />)}</datalist></>}</Field>
    <Field label={v.kind === 'transfer' ? 'Nereden' : v.kind === 'income' ? 'Hangi hesaba' : 'Nereden ödendi'}>{(id) => <Select id={id} value={v.accountId} onChange={(x) => up({ accountId: x })} options={s.accounts.filter((a) => a.type !== 'credit' || spend).map((a): [string, string] => [a.id, a.name]).concat(acc ? [] : [[v.accountId, 'Seç']])} />}</Field>
    {v.kind === 'transfer' && <Field label="Nereye" hint="Kart seçersen kart borcundan düşer.">{(id) => <Select id={id} value={v.toAccountId ?? ''} onChange={(x) => up({ toAccountId: x })} options={[['', 'Seç'], ...s.accounts.filter((a) => a.id !== v.accountId).map((a): [string, string] => [a.id, a.name])]} />}</Field>}
    {v.kind === 'expense' && acc?.type === 'credit' && <Field label="Taksit" hint={(v.installments ?? 1) > 1 && v.amount ? `Ayda ${tl(Math.round(v.amount / v.installments!))}. Tutara toplamı yaz.` : undefined}>{(id) => <Select id={id} value={String(v.installments ?? 1)} onChange={(x) => up({ installments: Number(x) })} options={Array.from({ length: 36 }, (_, i): [string, string] => [String(i + 1), i ? `${i + 1} taksit` : 'Tek çekim'])} />}</Field>}
    {spend && <div className="g2"><Field label="Kategori">{(id) => <Select id={id} value={v.category ?? 'Diğer'} onChange={(x) => { setCatSet(true); up({ category: x }); }} options={CATEGORIES} />}</Field><Field label="Kimin için">{(id) => <Select id={id} value={v.context ?? 'Kişisel'} onChange={(x) => up({ context: x as Tx['context'] })} options={CONTEXTS} />}</Field></div>}
    {spend && !!s.cars?.length && <><div className="g2"><Field label="Araç masrafı">{(id) => <Select id={id} value={car?.id ?? ''} onChange={(x) => { setCarSet(true); setErr(''); setCar(x ? { ...car, id: x, kind: car?.kind ?? carFor({ ...s, cars: s.cars!.slice(0, 1) }, v)?.kind ?? 'Diğer' } : undefined); }} options={[['', 'Hayır'], ...s.cars!.map((c): [string, string] => [c.id, c.name])]} />}</Field>{car && <Field label="Türü">{(id) => <Select id={id} value={car.kind} onChange={(x) => { const kind = x as CarKind; setCarSet(true); setCar({ ...car, kind }); if (!tx && !draft && (!catSet || preset?.car)) up({ category: categoryOf(kind) }); }} options={CAR_KINDS} />}</Field>}</div>
      {car && <div className="g2"><Field label="Kilometre" hint="İsteğe bağlı">{(id) => <input id={id} inputMode="numeric" value={kmIn} onChange={(e) => { setKmText(e.target.value); setErr(''); }} />}</Field>{car.kind === 'Yakıt' && <Field label="Litre" hint={v.amount > 0 && toNum(litres) ? `Litresi ${tl(Math.round(v.amount / toNum(litres)!))}` : 'İsteğe bağlı'}>{(id) => <input id={id} inputMode="decimal" value={litres} onChange={(e) => { setLitres(e.target.value); setErr(''); }} />}</Field>}</div>}
      {car?.kind === 'Yakıt' && <label className="check"><input type="checkbox" checked={!!car.full} onChange={(e) => setCar({ ...car, full: e.target.checked })} />Depoyu tam doldurdum</label>}</>}
    {siblings > 0 && <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Kategori ve kişi seçimini bu mağazanın diğer {siblings} kaydına da uygula</label>}
    {v.kind === 'expense' && v.context === 'İş' && <label className="check"><input type="checkbox" checked={!!v.reimbursed} onChange={(e) => up({ reimbursed: e.target.checked || undefined })} />İşten geri aldım</label>}
    {v.kind === 'expense' && <div className="form"><span className="lab">Fişteki ürünler{open ? '' : ` (${items.length})`}</span>{!open && <><div className="mini">{items.map((i) => <div key={i.key}><span>{i.name} <small>{i.qty} {i.unit}</small></span><b>{tl(i.total ?? 0)}</b></div>)}</div><div className="btns"><button type="button" className="btn" onClick={() => setOpen(true)}>Ürünleri düzenle</button></div></>}{open && items.map((i) => <div className="item" key={i.key}><input aria-label="Ürün adı" placeholder="Ürün" value={i.name} onChange={(e) => setItem(i.key, { name: e.target.value })} /><input aria-label="Miktar" inputMode="decimal" value={i.qty} onChange={(e) => setItem(i.key, { qty: e.target.value })} /><Select label="Birim" value={i.unit} onChange={(x) => setItem(i.key, { unit: x })} options={Object.keys(UNITS)} /><Money label="Ürün tutarı" value={i.total} onChange={(x) => setItem(i.key, { total: x })} /><button type="button" className="x" aria-label="Ürünü sil" onClick={() => setItems(items.filter((x) => x.key !== i.key))}>×</button></div>)}
      {open && <div className="btns"><button type="button" className="btn" onClick={() => setItems([...items, { key: k++, name: '', qty: '1', unit: 'adet', total: null }])}>Ürün ekle</button></div>}
      {items.length > 0 && <><Field label="Fiş indirimi">{(id) => <Money id={id} value={v.discount || null} onChange={(x) => up({ discount: x ?? 0 })} />}</Field><p style={{ fontSize: 14 }}>{diff === 0 ? 'Ürünlerin toplamı tutarla aynı.' : `Ürünlerin toplamı ${tl(sum)}, fark ${tl(Math.abs(diff))}.`}</p></>}</div>}
    {err && <p className="err" role="alert">{err}</p>}
    <div className="foot">{tx && <button type="button" className="btn bad sp" onClick={() => { update((x) => ({ ...x, txs: x.txs.filter((t) => t.id !== tx.id) }), 'İşlem silindi'); onClose(); }}>Sil</button>}{draft && <button type="button" className="btn sp" onClick={() => onClose(false)}>Atla</button>}<button className={similar ? 'btn' : 'btn pri'}>{similar ? 'Yeni kaydet' : 'Kaydet'}</button>{similar && <button type="button" className="btn pri" onClick={() => save(similar)}>{similar.items?.length ? 'Ürünlerini yenile' : 'Ona ekle'}</button>}{similar?.items?.length && items.length > 0 ? <button type="button" className="btn" onClick={() => save(similar, true)}>Ürünleri ona kat</button> : null}</div>
  </form></Modal>;
}
