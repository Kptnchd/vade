import type { Holding, HoldingKind, State } from './types.ts';

/** Kurla çevrilen türler; fiyat birim başına kuruş olarak girilir. */
export const RATED: HoldingKind[] = ['gram', 'ceyrek', 'usd', 'eur'];
export const HOLDING_KINDS: [HoldingKind, string, string][] = [
  ['gram', 'Gram altın', 'gr'], ['ceyrek', 'Çeyrek altın', 'adet'], ['usd', 'Dolar', 'USD'], ['eur', 'Euro', 'EUR'], ['tl', 'TL nakit', 'TL'], ['diger', 'Diğer (TL değeri)', 'TL'],
];
export const kindName = (k: HoldingKind) => HOLDING_KINDS.find((x) => x[0] === k)![1];
export const unitOf = (k: HoldingKind) => HOLDING_KINDS.find((x) => x[0] === k)![2];
export const rateLabel: Partial<Record<HoldingKind, string>> = { gram: 'Gram altın (TL)', ceyrek: 'Çeyrek altın (TL)', usd: '1 dolar (TL)', eur: '1 euro (TL)' };

/** TL karşılığı kuruş olarak. Kuru girilmemişse undefined. */
export function holdingValue(s: State, h: Holding): number | undefined {
  if (!RATED.includes(h.kind)) return Math.round(h.qty * 100);
  const p = s.rates?.[h.kind]?.price;
  return p === undefined ? undefined : Math.round(h.qty * p);
}
export function savingsTotal(s: State): { total: number; missing: number } {
  let total = 0, missing = 0;
  for (const h of s.holdings ?? []) { const v = holdingValue(s, h); if (v === undefined) missing++; else total += v; }
  return { total, missing };
}
/** "12,5" ve "1.250,5" biçimleri; geçersizse null. */
export function toQty(x: string): number | null {
  const t = x.trim().includes(',') ? x.trim().replace(/\./g, '').replace(',', '.') : x.trim();
  const n = Number(t);
  return t !== '' && Number.isFinite(n) && n > 0 && n <= 1e9 ? n : null;
}
