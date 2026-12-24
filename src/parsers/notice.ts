import { merchant } from './merchant.ts';

/**
 * Ziraat POS bildirimi: kartla yapılan her harcama için banka tek sayfalık bir PDF gönderir.
 * Bildirimde tarih, saat, işyeri ve tutar açıkça yazılı olduğu için bir satır olarak okunur.
 */
export function isPosNotice(lines: string[]): boolean {
  const all = lines.join('\n');
  return /İŞLEM TARİHİ/.test(all) && /Çekilmiştir|Yatırılmıştır/.test(all);
}

/** Bildirimleri tablo satırına çevirir. Aynı tarih, saat ve tutarlı bildirim bir kez sayılır. */
export function posNotices(docs: string[][]): { lines: string[]; skipped: number } {
  const seen = new Set<string>(), lines: string[] = []; let skipped = 0;
  for (const doc of docs) {
    const all = doc.join('\n');
    const when = /İŞLEM TARİHİ\s*:\s*(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2}:\d{2})/.exec(all);
    const sum = /Hesabınızdan\s+([\d.]+,\d{2})\s*TL[^\n]*?Çekilmiştir/.exec(all);
    const shop = [...all.matchAll(/İŞYERİ:\s*([^\n]+)/g)].map((m) => m[1].trim()).at(-1);
    if (!when || !sum || !shop) { skipped++; continue; }
    const key = `${when[3]}-${when[2]}-${when[1]} ${when[4]} ${sum[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`${when[1]}.${when[2]}.${when[3]}\t${merchant(shop)}\t-${sum[1]}`);
  }
  return { lines, skipped };
}
