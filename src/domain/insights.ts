import type { Item, State, Tx, Unit } from './types.ts';
import { diffDays, monthOf } from './dates.ts';
import { norm } from './ledger.ts';

export const isSpending = (t: Tx) => t.kind === 'expense' || t.kind === 'refund';
const signed = (t: Tx) => (t.kind === 'refund' ? -t.amount : t.amount);
export function groupSpending(s: State, month: string, key: (t: Tx) => string): { name: string; amount: number }[] {
  const m = new Map<string, number>();
  for (const t of s.txs) if (isSpending(t) && monthOf(t.date) === month) m.set(key(t), (m.get(key(t)) ?? 0) + signed(t));
  return [...m].map(([name, amount]) => ({ name, amount })).filter((x) => x.amount !== 0).sort((a, b) => b.amount - a.amount);
}
/** untilDay: ayı ortasında karşılaştırırken yalnızca o güne kadar */
export const monthTotal = (s: State, month: string, untilDay = 31) => s.txs.reduce((n, t) => (isSpending(t) && monthOf(t.date) === month && Number(t.date.slice(8)) <= untilDay ? n + signed(t) : n), 0);

export interface Product { key: string; name: string; unit: Unit; total: number; qty: number; times: number; points: { date: string; unitPrice: number; store: string }[] }
/** month verilirse yalnızca o ayın fişleri. Birim fiyat kuruş/birimdir. */
export function products(s: State, month?: string): Product[] {
  const m = new Map<string, Product>();
  for (const t of [...s.txs].sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.kind !== 'expense' || (month && monthOf(t.date) !== month)) continue;
    // Fiş indirimi ürünlere tutarları oranında dağıtılır.
    const gross = itemsTotal(t.items ?? []), share = gross > 0 && t.discount ? Math.max(0, gross - t.discount) / gross : 1;
    for (const i of t.items ?? []) {
      if (i.qty <= 0 || i.total <= 0) continue;
      const own = `${norm(i.name)}|${i.unit}`, alias = s.aliases && Object.hasOwn(s.aliases, own) ? s.aliases[own] : own, key = alias.endsWith(`|${i.unit}`) ? alias : own;
      const p = m.get(key) ?? { key, name: i.name, unit: i.unit, total: 0, qty: 0, times: 0, points: [] };
      const paid = i.total * share;
      p.total += Math.round(paid); p.qty += i.qty; p.times++;
      p.points.push({ date: t.date, unitPrice: paid / i.qty, store: t.title });
      m.set(key, p);
    }
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
export interface PriceChange { product: Product; from: number; to: number; pct: number; fromDate: string; toDate: string; suspicious: boolean; cheapest?: { store: string; unitPrice: number } }
const median = (l: number[]) => { const a = [...l].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
/** Farklı aylarda alınmış ürünler. Her ayın ortanca birim fiyatı karşılaştırılır; 3 katı aşan fark okuma hatası sayılıp ortalamaya katılmaz. */
export function priceChanges(s: State): { items: PriceChange[]; index: number | null } {
  const items: PriceChange[] = [];
  for (const product of products(s)) {
    const a = product.points[0], b = product.points.at(-1)!, ma = monthOf(a.date), mb = monthOf(b.date);
    if (ma === mb) continue;
    const at = (m: string) => median(product.points.filter((p) => monthOf(p.date) === m).map((p) => p.unitPrice)), from = at(ma), to = at(mb);
    const recent = product.points.filter((p) => diffDays(p.date, b.date) <= 60).sort((x, y) => x.unitPrice - y.unitPrice)[0], suspicious = to / from > 3 || from / to > 3;
    items.push({ product, from, to, pct: (to / from - 1) * 100, fromDate: a.date, toDate: b.date, suspicious, cheapest: !suspicious && recent.store !== b.store && recent.unitPrice < b.unitPrice * 0.99 ? recent : undefined });
  }
  const ok = items.filter((i) => !i.suspicious), w = ok.reduce((n, i) => n + i.product.total, 0);
  return { items: items.sort((a, b) => Number(a.suspicious) - Number(b.suspicious) || b.pct - a.pct), index: w ? ok.reduce((n, i) => n + i.pct * i.product.total, 0) / w : null };
}
export const itemsTotal = (items: Item[], discount = 0) => items.reduce((n, i) => n + i.total, 0) - discount;

const WORDS: [RegExp, string][] = [
  [/faizi?\b|\bbsmv\b|\bkkdf\b|kart aidat|kampanyasi ucreti|nakit avans ucreti|mesaj ucreti|gecikme|\bhesap isletim/, 'Faiz ve kart masrafı'],
  [/sigorta|kasko|\baxa\b|allianz|\bdask\b/, 'Sigorta'],
  [/\bebebek\b|baby\b|\bbebek|oyuncak|toyzz|\bjoker\b|cocuk/, 'Çocuk'],
  [/yemek ?sepeti|getir ?yemek|(uber ?eats|trendyol|trendyolgo) yemek|restoran|restaurant|lokanta|kafe\b|\bcafe|kahve|coffee|burger|pizza|doner|kebap|kebab|pasta(ne|nesi|hane)?\b|baklava|kofte|komagene|\bborek|waffle|dondurma|kokorec|\bpide\b|lahmacun|corba|starbucks|\bbufe\b|misirci|\bet lokan/, 'Yeme içme'],
  [/elektrik (fatura|dagitim|perakende)|\benerjisa|\bck (bogazici|akdeniz)|\bayedas|dogalgaz|dogal gaz|igdas|\biski\b|\baski\b|\bbuski\b|su (fatura|idare)|ve kanal|turkcell|vodafone|turksat|turk telekom|internet|superonline|turknet|\bfatura/, 'Faturalar'],
  [/^trendyol\b|hepsiburada|\bn11\b|dolap com|amazon(?! ?prime)|temu\b|aliexpress|cicek ?sepeti|\btyg\b/, 'İnternet alışverişi'],
  [/\bopet|\bshell\b|petrol|petro\b|\bpet \d|akaryakit|\baytemiz|\blukoil|\bbp\b|\boht\b|enerji (akar|petro)|total ?energies|total istasyon|istanbulkart|\btaksi\b|\buber\b(?! eats)|\bbitaksi|otopark?\b|otopar\b|ispark\b|\bhgs\b|\bogs\b|\bmetro (istanbul|turizm)|\bthy\b|turk hava yol|pegasus|\bobilet|\btcdd|burulas|havaist|\bido\b|deniz otobus|\boto (yedek|lastik|yikama|servis)|\w+yedek\b|nakliye/, 'Ulaşım'],
  [/migros|\bbim\b|\ba ?101\b|\bsok\b|^sok|carrefour|market\b|marketi|\bmarketler|\bgross|\bfile\b|kasap|kasab|manav|\bfirin|cagri (magaza|gida)|hakmar|\btarim (kredi|k)\b|balikci|ekmek|\bgida\b|unlu mam|\bmopas\b|\bgetir\b|sumatik|yumurta|sarkuteri|kuruyemis|ozdilek/, 'Market'],
  [/\bkira(si)?\b|\baidat/, 'Kira ve aidat'],
  [/eczane|eczanesi|\becz\b|hastane|medikal|medipol|memorial|acibadem|dis klin|\boptik\b|saglik/, 'Sağlık'],
  [/lc waikiki|\blcw|defacto|\bkoton\b|giyim|ayakkabi|\bflo\b|mavi (jeans|giyim)|decathlon|butik|lescon|\bzara\b|\bh m\b|homewear|\bspor\b/, 'Giyim'],
  [/\bikea|koctas|bauhaus|teknosa|mediamarkt|media markt|vatan bilg|mobilya|madame coco|yatas|dekor|yapi m|elektroni/, 'Ev ve eşya'],
  [/netflix|spotify|youtube|icloud|apple com|google|abonelik|disney|openai|chatgpt|anthropic|claude|amazon ?prime|zoom com|^tv$|duolingo|strava|real debrid/, 'Abonelik'],
  [/gameplus|\bgame\b|steam|playstation|sinema|biletix|passo|\bmuze/, 'Eğlence'],
  [/kitap|kirtasiye|\bokul|\bkurs\b|udemy|yayin|\barastirma/, 'Eğitim'],
  [/\bbagis|\bvakfi?\b|dernegi|kizilay|\borg tr\b/, 'Bağış'],
  [/\bucret(i|leri)?\b|komisyon|\bvergi|harclar|noter/, 'Vergi ve ücret'],
  [/polis ?evi|ogretmen ?evi|\botel\b|\bhotel\b|pansiyon/, 'Tatil ve konaklama'],
];
/** Önce kullanıcının düzelttiği satıcılar, sonra bilinen kelimeler. */
export function guessCategory(s: State, title: string): string {
  const n = norm(title);
  return (Object.hasOwn(s.rules, n) ? s.rules[n] : undefined) ?? WORDS.find(([r]) => r.test(n))?.[1] ?? 'Diğer';
}
/** Aynı hesap ve tutarda, 3 gün içinde kayıtlı işlem */
export const findSimilar = (s: State, t: Pick<Tx, 'accountId' | 'amount' | 'date' | 'kind'> & { id?: string }) =>
  s.txs.find((x) => x.id !== t.id && x.kind === t.kind && x.accountId === t.accountId && x.amount === t.amount && Math.abs(diffDays(x.date, t.date)) <= 3);
