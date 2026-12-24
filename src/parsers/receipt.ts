import type { Item, State, Tx, Unit } from '../domain/types.ts';
import { CATEGORIES } from '../domain/types.ts';
import { validDate } from '../domain/dates.ts';
import { guessCategory, itemsTotal } from '../domain/insights.ts';
import { norm } from '../domain/ledger.ts';
import { pickAccount } from '../domain/importer.ts';
import { diffDays } from '../domain/dates.ts';
import { toKurus } from './number.ts';

export interface Receipt { store: string; date: string; total: number; discount: number; payment: string; category: string; note: string; items: Item[]; diff: number }
export class ReceiptError extends Error {}
const UNITS: Record<string, [Unit, number]> = { adet: ['adet', 1], ad: ['adet', 1], paket: ['adet', 1], kg: ['kg', 1], gr: ['kg', 1000], g: ['kg', 1000], lt: ['lt', 1], l: ['lt', 1], litre: ['lt', 1], ml: ['lt', 1000] };
const kurus = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) : typeof v === 'string' ? toKurus(v) : null);
const text = (v: unknown, n = 160) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** Metnin içindeki JSON nesnelerini bulur; sohbetten kopyalanan açıklama ve ``` işaretleri sorun olmaz. */
function objects(s: string): { list: any[]; cut: boolean } {
  const list: any[] = []; let failed = 0;
  for (let i = s.indexOf('{'); i >= 0; i = s.indexOf('{', i + 1)) {
    if (!/^\{\s*"/.test(s.slice(i, i + 40))) continue;
    let depth = 0, str = false, j = i;
    for (; j < s.length; j++) {
      const c = s[j];
      if (str) { if (c === '\\') j++; else if (c === '"') str = false; continue; }
      if (c === '"') str = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) break;
    }
    if (depth !== 0 || j >= s.length) return { list, cut: true };
    try { list.push(JSON.parse(s.slice(i, j + 1))); i = j; } catch { if (++failed > 100) break; }
  }
  return { list, cut: false };
}
export function parseReceipts(input: string, today: string): Receipt[] {
  // Telefon klavyesinin çevirdiği kıvrık tırnaklar düzeltilir.
  if (input.length > 100_000) throw new ReceiptError('Metin çok uzun. Fişleri birkaç parçada yapıştır.');
  let found = objects(input); if (!found.list.length) found = objects(input.replace(/[“”„]/g, '"'));
  if (found.cut) throw new ReceiptError('Fiş verisi yarım kalmış. Kod kutusunun tamamını kopyala.');
  const list = found.list.flatMap((o) => (Array.isArray(o.fisler) ? o.fisler : o.urunler || o.toplam ? [o] : []));
  if (!list.length) throw new ReceiptError(/"?fisler"?/.test(input) ? 'Veri yarım kalmış görünüyor. Kod kutusunun tamamını kopyala.' : 'Bu metinde fiş verisi yok. Sohbetteki kod kutusunun tamamını kopyala.');
  return list.map((f: any, n: number): Receipt => {
    const who = `${n + 1}. fiş`; if (!f || typeof f !== 'object') throw new ReceiptError(`${who} okunamadı.`);
    const cutBy = f.indirim === undefined || f.indirim === null || f.indirim === '' ? 0 : kurus(f.indirim); if (cutBy === null) throw new ReceiptError(`${who}: indirim okunamadı.`);
    let discount = Math.abs(cutBy); const total = kurus(f.toplam), date = text(f.tarih, 10);
    if (!total || total <= 0) throw new ReceiptError(`${who}: toplam okunamadı.`);
    if (!Array.isArray(f.urunler ?? [])) throw new ReceiptError(`${who}: ürün listesi okunamadı.`);
    const items = (f.urunler ?? []).flatMap((u: any, k: number): Item[] => {
      const [name, qty, unit, sum] = Array.isArray(u) ? u : [u?.ad, u?.miktar, u?.birim, u?.tutar];
      const t = kurus(sum), q = typeof qty === 'string' ? Number(qty.replace(',', '.')) : Number(qty ?? 1), uk = text(unit ?? 'adet', 10).toLocaleLowerCase('tr'), un = Object.hasOwn(UNITS, uk) ? UNITS[uk] : undefined;
      if (t !== null && t <= 0) { discount -= t; return []; } // eksi satır indirimdir, bedelsiz ürün atlanır
      if (!text(name) || t === null || !(q > 0) || !un) throw new ReceiptError(`${who}, ${k + 1}. ürün okunamadı${text(name) ? `: ${text(name)}` : ''}.`);
      return [{ name: text(name, 80), qty: Math.round((q / un[1]) * 1000) / 1000 || q / un[1], unit: un[0], total: t }];
    });
    return { store: text(f.magaza) || 'Mağaza', date: validDate(date) && date <= today ? date : '', total, discount, payment: text(f.odeme, 60), category: CATEGORIES.includes(f.kategori) ? f.kategori : '', note: text(f.not, 200), items, diff: items.length ? itemsTotal(items, discount) - total : 0 };
  });
}
/** Fişi işlem taslağına çevirir. Ekstreden gelmiş aynı harcama varsa hesabını ondan alır. */
export function receiptDraft(s: State, r: Receipt, today: string, id: string): { tx: Tx; match?: Tx } {
  const date = r.date || today;
  const near = s.txs.filter((t) => t.kind === 'expense' && t.amount === r.total && Math.abs(diffDays(t.date, date)) <= 3).sort((a, b) => Number(!!a.items) - Number(!!b.items) || Math.abs(diffDays(a.date, date)) - Math.abs(diffDays(b.date, date)));
  const match = near[0], pay = norm(r.payment), meal = /setcard|yemek|multinet|sodexo|pluxee|edenred|ticket|metropol/.test(pay), pre = s.accounts.filter((a) => a.type === 'prepaid');
  const acc = match?.accountId ?? pickAccount(r.payment, s.accounts) ?? (meal && pre.length === 1 ? pre[0].id : '');
  const known = Object.hasOwn(s.rules, norm(r.store)) ? s.rules[norm(r.store)] : undefined;
  return { match, tx: { id, date, kind: 'expense', accountId: acc, amount: r.total, title: r.store, category: match?.category && match.category !== 'Diğer' ? match.category : known ?? (r.category || guessCategory(s, r.store)), context: match?.context ?? 'Ev', installments: 1, items: r.items.length ? r.items : undefined, discount: r.discount || undefined, source: 'manual' } };
}
