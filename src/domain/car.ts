import type { Car, CarKind, State, Tx } from './types.ts';
import { addDays, addMonths, dateIn, dateLabel, dayOf, diffDays, monthOf } from './dates.ts';
import { norm } from './ledger.ts';

const FUEL_ITEM = /motorin|benzin|kursunsuz|\blpg\b|otogaz|dizel|diesel|akaryakit/;
const KINDS: [RegExp, CarKind][] = [
  [/\blastik/, 'Lastik'],
  [/tuvturk|\barac muayene|\bfenni muayene/, 'Muayene'],
  [/\bkasko|trafik sigorta/, 'Sigorta'],
  [/\bmtv\b|motorlu tasit/, 'Vergi'],
  [/trafik (para )?ceza/, 'Ceza'],
  [/\boto ?yikama/, 'Yıkama'],
  [/otopark|otopar\b|\bispark\b|\bhgs\b|\bogs\b|otoyol|avrasya tunel/, 'Otopark ve geçiş'],
  [/\boto (servis|bakim)|yag degisim|periyodik bakim/, 'Bakım'],
  [/\boto (yedek|tamir|elektrik|kaporta)|kaporta/, 'Onarım'],
  [/\bopet|\bshell\b|petrol|petro\b|akaryakit|\baytemiz|\blukoil|\bbp\b|enerji (akar|petro)|total ?energies|total istasyon|motorin|benzin|otogaz/, 'Yakıt'],
];
/** İşyeri adından araç masrafı türü. Emin olunamayanlar boş döner. */
export const guessCarKind = (title: string): CarKind | undefined => { const n = norm(title); return KINDS.find(([r]) => r.test(n))?.[1]; };
export const categoryOf = (k: CarKind) => (k === 'Sigorta' ? 'Sigorta' : k === 'Vergi' || k === 'Ceza' ? 'Vergi ve ücret' : 'Ulaşım');
/** Yakıt fişindeki litre */
export const fuelLitres = (t: Pick<Tx, 'items'>) => { const n = (t.items ?? []).filter((i) => i.unit === 'lt' && FUEL_ITEM.test(norm(i.name))).reduce((x, i) => x + i.qty, 0); return n > 0 ? n : undefined; };
/** Tek araç varsa yeni kaydın araca bağlanacak hâli */
export function carFor(s: State, t: Pick<Tx, 'title' | 'items'>): Tx['car'] {
  if (s.cars?.length !== 1) return undefined;
  const litres = fuelLitres(t), kind = litres ? 'Yakıt' : guessCarKind(t.title);
  return kind && { id: s.cars[0].id, kind, ...(litres ? { litres } : {}) };
}
const spend = (t: Tx) => t.kind === 'expense' || t.kind === 'refund', signed = (t: Tx) => (t.kind === 'refund' ? -t.amount : t.amount);
export const carTxs = (s: State, id: string) => s.txs.filter((t) => t.car?.id === id && spend(t)).sort((a, b) => b.date.localeCompare(a.date) || (b.car!.km ?? 0) - (a.car!.km ?? 0));
/** Araca ait görünen ama bağlanmamış son bir yılın harcamaları */
export function carSuggestions(s: State, today: string): { tx: Tx; kind: CarKind }[] {
  const skip = new Set(s.carSkip);
  return s.txs.flatMap((tx) => { if (!spend(tx) || tx.car || skip.has(tx.id) || diffDays(tx.date, today) > 365) return []; const kind = fuelLitres(tx) ? 'Yakıt' as const : guessCarKind(tx.title); return kind ? [{ tx, kind }] : []; }).sort((a, b) => b.tx.date.localeCompare(a.tx.date));
}
export interface Reading { date: string; km: number }
/** Elle girilen ve masraflarla gelen kilometreler, eskiden yeniye */
export const readings = (s: State, c: Car): Reading[] => [...(c.readings ?? []), ...(c.service?.lastDate && c.service.lastKm ? [{ date: c.service.lastDate, km: c.service.lastKm }] : []), ...carTxs(s, c.id).flatMap((t) => (t.car!.km ? [{ date: t.date, km: t.car!.km }] : []))].sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km);
/** Kilometre, tarihe göre önceki ve sonraki kayıtlarla çelişiyorsa çelişen kayıt */
export const kmConflict = (l: Reading[], date: string, km: number) => l.find((r) => (r.date < date && r.km > km) || (r.date > date && r.km < km));

export interface Fuel { avg?: number; last?: number; km: number }
/** Dolu depodan dolu depoya 100 km'de litre. Litresi bilinmeyen bir dolum araya girerse o aralık hesaba katılmaz. */
export function consumption(s: State, c: Car): Fuel {
  const l = carTxs(s, c.id).filter((t) => t.kind === 'expense' && t.car!.kind === 'Yakıt').sort((a, b) => a.date.localeCompare(b.date) || (a.car!.km ?? 0) - (b.car!.km ?? 0));
  let from: number | undefined, sum = 0, ok = true, km = 0, litres = 0, last: number | undefined;
  for (const { car } of l) {
    if (car!.litres) sum += car!.litres; else ok = false;
    if (!car!.full || !car!.km) continue;
    if (from !== undefined && ok && car!.km > from) { km += car!.km - from; litres += sum; last = (sum / (car!.km - from)) * 100; }
    from = car!.km; sum = 0; ok = true;
  }
  return { avg: km ? (litres / km) * 100 : undefined, last, km };
}
/** İlk ve son kilometre kaydı arasındaki masrafın kilometreye bölümü, kuruş. İlk gündeki masraf önceki yola aittir. */
export function costPerKm(s: State, c: Car): { perKm: number; km: number } | undefined {
  // Masraf kaydı başlamadan önceki yol hesaba katılmaz, yoksa masraf olduğundan düşük görünür.
  const since = carTxs(s, c.id).at(-1)?.date, r = readings(s, c).filter((x) => since && x.date >= since); if (r.length < 2) return undefined;
  const a = r[0], b = r.at(-1)!, km = b.km - a.km; if (km < 100) return undefined;
  return { km, perKm: carTxs(s, c.id).filter((t) => t.date > a.date && t.date <= b.date).reduce((n, t) => n + signed(t), 0) / km };
}
export const carTotal = (s: State, id: string, from: string, to: string) => carTxs(s, id).filter((t) => t.date >= from && t.date <= to).reduce((n, t) => n + signed(t), 0);
export function carByKind(s: State, id: string, from: string, to: string): { name: string; amount: number }[] {
  const m = new Map<string, number>(); for (const t of carTxs(s, id)) if (t.date >= from && t.date <= to) m.set(t.car!.kind, (m.get(t.car!.kind) ?? 0) + signed(t));
  return [...m].map(([name, amount]) => ({ name, amount })).filter((x) => x.amount !== 0).sort((a, b) => b.amount - a.amount);
}

export interface CarDue { key: string; name: string; date?: string; days?: number; kmLeft?: number; estimated?: boolean }
const plusMonths = (d: string, n: number) => dateIn(addMonths(monthOf(d), n), dayOf(d));
/** Yaklaşan muayene, sigorta, vergi ve bakım. En yakını önce. */
export function carDues(s: State, c: Car, today: string): CarDue[] {
  const out: CarDue[] = [], put = (key: string, name: string, date?: string) => { if (date) out.push({ key, name, date, days: diffDays(today, date) }); };
  put('muayene', 'Muayene', c.dates?.inspection); put('trafik', 'Trafik sigortası', c.dates?.traffic); put('kasko', 'Kasko', c.dates?.casco);
  if (c.mtv) {
    // Taksitler ocak ve temmuzda. O yarıyılda vergi kaydı varsa ödenmiş sayılır.
    const y = Number(today.slice(0, 4)), paid = (p: string) => carTxs(s, c.id).some((t) => t.kind === 'expense' && t.car!.kind === 'Vergi' && `${t.date.slice(0, 4)}-${t.date.slice(5, 7) < '07' ? 1 : 2}` === p);
    const next = [[`${y}-01-31`, `${y}-1`], [`${y}-07-31`, `${y}-2`], [`${y + 1}-01-31`, `${y + 1}-1`], [`${y + 1}-07-31`, `${y + 1}-2`]].find(([d, p]) => d >= today && !paid(p));
    if (next) put(`mtv:${next[1]}`, `MTV ${next[1].endsWith('1') ? '1' : '2'}. taksit`, next[0]);
  }
  const v = c.service;
  if (v?.km || v?.months) {
    const done = carTxs(s, c.id).filter((t) => t.kind === 'expense' && t.car!.kind === 'Bakım').map((t) => ({ date: t.date, km: t.car!.km }));
    if (v.lastDate) done.push({ date: v.lastDate, km: v.lastKm });
    const last = done.sort((a, b) => b.date.localeCompare(a.date))[0];
    if (last) {
      const date = v.months ? plusMonths(last.date, v.months) : undefined, r = readings(s, c), end = r.at(-1);
      // Son kayıttan bugüne gidilen yol, son altı ayın ortalamasıyla tahmin edilir.
      const start = end && r.find((x) => x.date >= addDays(end.date, -180)), span = start && end ? diffDays(start.date, end.date) : 0, daily = span >= 14 ? (end!.km - start!.km) / span : 0;
      const gone = end ? diffDays(end.date, today) * daily : 0, kmLeft = v.km && last.km && end ? Math.round(last.km + v.km - end.km - Math.max(0, gone)) : undefined;
      if (date || kmLeft !== undefined) out.push({ key: `bakim:${last.date}`, name: 'Periyodik bakım', date, days: date ? diffDays(today, date) : undefined, kmLeft, estimated: gone >= 1 });
    }
  }
  const near = (d: CarDue) => Math.min(d.days ?? Infinity, d.kmLeft === undefined ? Infinity : d.kmLeft / 40);
  return out.sort((a, b) => near(a) - near(b));
}
const n0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
export const kmText = (n: number) => `${n0.format(n)} km`;
export function dueText(d: CarDue): string {
  const p: string[] = [];
  if (d.kmLeft !== undefined) p.push(d.kmLeft < 0 ? `${kmText(-d.kmLeft)} geçti` : `${d.estimated ? 'yaklaşık ' : ''}${kmText(d.kmLeft)} kaldı`);
  if (d.days !== undefined) p.push(d.days < 0 ? `${-d.days} gün geçti` : d.days === 0 ? 'bugün' : `${d.days} gün kaldı`);
  return p.join(', ');
}
export const dueLevel = (d: CarDue): 'late' | 'soon' | '' => ((d.days ?? 1) < 0 || (d.kmLeft ?? 1) < 0 ? 'late' : (d.days ?? 99) <= 30 || (d.kmLeft ?? 9999) <= 1000 ? 'soon' : '');
/** Özet sayfası uyarıları */
export const carTips = (s: State, today: string) => (s.cars ?? []).flatMap((c) => carDues(s, c, today).filter(dueLevel).map((d) => ({ id: `arac:${c.id}:${d.key}:${d.date ?? ''}:${dueLevel(d)}`, tone: (dueLevel(d) === 'late' || (d.days ?? 99) <= 7 ? 'warn' : 'info') as 'warn' | 'info', text: `${c.name}, ${d.name.toLocaleLowerCase('tr').replace('mtv', 'MTV')}: ${dueText(d)}${d.date ? ` (${dateLabel(d.date)})` : ''}.` })));
export function removeCar(s: State, id: string): State { return { ...s, cars: s.cars?.filter((c) => c.id !== id), txs: s.txs.map((t) => { if (t.car?.id !== id) return t; const { car: _, ...rest } = t; return rest; }) }; }
