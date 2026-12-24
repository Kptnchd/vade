import type { Picture } from './pdf.ts';
import { crop, findTable, solveChain, toGray, type Gray, type Piece } from './raster.ts';
export interface Reader { read(image: Uint8Array, digits?: string): Promise<Piece[]>; close(): Promise<void> }
/** Yazı tanıma tamamen cihazda çalışır, dosyaları bu siteden iner. Yalnızca resimli belge yüklenince açılır. */
export async function openReader(options: Record<string, unknown>, wrap: (b: Uint8Array) => any): Promise<Reader> {
  const { createWorker } = (await import('tesseract.js')) as any, make = createWorker ?? ((await import('tesseract.js')) as any).default.createWorker, w = await make('tur', 1, options);
  return {
    async read(image, digits = '') {
      await w.setParameters({ tessedit_pageseg_mode: '6', user_defined_dpi: '300', tessedit_char_whitelist: digits });
      const r = await w.recognize(wrap(image), {}, { blocks: true, text: false });
      return (r.data.blocks ?? []).flatMap((b: any) => b.paragraphs.flatMap((p: any) => p.lines.map((l: any) => ({ y: (l.bbox.y0 + l.bbox.y1) / 2, h: l.bbox.y1 - l.bbox.y0, text: l.text.trim() })))).filter((l: Piece) => l.text);
    },
    close: () => w.terminate(),
  };
}
async function gray(p: Picture): Promise<Gray> {
  if (p.data) return toGray(p.data, p.width, p.height);
  const c = document.createElement('canvas'); c.width = p.width; c.height = p.height; const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(p.bitmap!, 0, 0);
  return toGray(x.getImageData(0, 0, p.width, p.height).data, p.width, p.height);
}
const DATE = /(\d{2})\D?(\d{2})\D?(20\d{2})/, tl = (k: number) => `${k < 0 ? '-' : ''}${Math.floor(Math.abs(k) / 100)},${String(Math.abs(k) % 100).padStart(2, '0')}`;
/** Resimli hesap dökümünü, diğer dökümlerle aynı yoldan okunacak sekmeli satırlara çevirir. */
export async function readPictures(pics: Picture[], reader: Reader, say: (step: string) => void = () => {}): Promise<string[]> {
  const out: string[] = [], K = 2, P = 12;
  for (const pic of pics) {
    const g = await gray(pic), t = findTable(g);
    if (!t) { say('yazılar okunuyor'); out.push(...(await reader.read(crop(g, 0, 0, g.width, g.height, g.width < 1400 ? K : 1))).map((l) => l.text)); continue; }
    say('başlık okunuyor');
    const head = (await reader.read(crop(g, 0, 0, g.width, t.top, K))).map((l) => l.text), last = t.columns.length - 1;
    const col = async ([a, b]: [number, number], digits?: string) => (await reader.read(crop(g, a, t.top, b, t.bottom, K), digits)).map((l) => ({ ...l, y: (l.y - P) / K }));
    say('tarihler okunuyor'); const dates = (await col(t.columns[0], '0123456789.')).filter((l) => DATE.test(l.text));
    say('tutarlar okunuyor'); const bal = await col(t.columns[last], '0123456789.,-'), amt = await col(t.columns[last - 1], '0123456789.,-');
    const near = (l: Piece[], y: number, max: number) => l.filter((x) => Math.abs(x.y - y) <= max).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]?.text ?? '';
    const step = Math.min(...dates.slice(1).map((d, i) => d.y - dates[i].y)), tol = Math.max(4, step * 0.4);
    const solved = solveChain(dates.map((d) => near(amt, d.y, tol)), dates.map((d) => near(bal, d.y, tol)));
    if (!solved) throw new Error('tutarlar doğrulanamadı');
    say('açıklamalar okunuyor'); const end = dates.at(-1)!.y + step * 1.2, mid = last >= 4 ? t.columns[last - 2] : [t.columns[1][0], t.columns[last - 1][0]] as [number, number];
    const words = (await reader.read(crop(g, mid[0], t.top, mid[1], Math.min(t.bottom, t.top + end), K))).map((l) => ({ ...l, y: (l.y - P) / K })), text = dates.map(() => [] as string[]);
    for (const w of words) { let k = 0; dates.forEach((d, i) => { if (Math.abs(d.y - w.y) < Math.abs(dates[k].y - w.y)) k = i; }); text[k].push(w.text); }
    // Alttaki "Borç / Alacak" toplamları son denetimdir.
    const foot = amt.filter((l) => l.y > end - step * 0.4).map((l) => Math.abs(Number(l.text.replace(/[^\d]/g, '')))).filter(Boolean), sum = (f: (v: number) => boolean) => Math.abs(solved.filter((s) => f(s.amount)).reduce((n, s) => n + s.amount, 0));
    const ok = foot.includes(sum((v) => v < 0)) && foot.includes(sum((v) => v > 0));
    out.push(...head, ...(ok ? ['Döküm toplamları tuttu'] : []), 'Tarih\tAçıklama\tTutar\tBakiye', ...dates.map((d, i) => { const m = DATE.exec(d.text)!; return [`${m[1]}.${m[2]}.${m[3]}`, text[i].join(' ').replace(/\t/g, ' '), tl(solved[i].amount), tl(solved[i].balance)].join('\t'); }));
  }
  return out;
}
