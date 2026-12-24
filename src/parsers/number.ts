/** Türkçe tutarı kuruşa çevirir. "1.250,00", "1.250", "1,234.56", "9607.5" ve "6405" biçimlerini tanır. Okunamazsa null döner. */
export function toKurus(raw: string): number | null {
  const s = raw.replace(/[₺\s]|TL|TRY/gi, '').replace(/[−–]/g, '-');
  let n: string;
  if (/^[+-]?\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s) || /^[+-]?\d+,\d{1,2}$/.test(s)) n = s.replace(/\./g, '').replace(',', '.');
  else if (/^[+-]?\d{1,3}(,\d{3})+\.\d{2}$/.test(s)) n = s.replace(/,/g, '');
  else if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) n = s.replace(/\./g, '');
  else if (/^[+-]?\d+(\.\d{1,2})?$/.test(s)) n = s;
  else return null;
  const k = Math.round(Number(n) * 100);
  return Math.abs(k) <= 1e13 ? k : null;
}
