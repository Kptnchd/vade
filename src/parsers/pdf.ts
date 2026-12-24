import type { TextItem } from './payslip.ts';
import { solveGlyphs } from './glyphs.ts';
export interface Picture { width: number; height: number; bitmap?: ImageBitmap; data?: Uint8Array | Uint8ClampedArray; kind?: number }
export interface PdfDoc { pages: TextItem[][]; /** Yazısı olmayan belgelerdeki sayfa resimleri */ pictures: Picture[] }
type M = [number, number, number, number, number, number];
const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/** Harfleri bozuk gömülmüş sayfayı çizim komutlarından okur. Tanınmayan harfler geçici işaretle döner. */
function drawnText(ops: { fnArray: number[]; argsArray: any[] }, O: Record<string, number>, sign: (font: string, code: number, width: number) => string): TextItem[] {
  const out: TextItem[] = [], stack: any[] = []; let ctm: M = [1, 0, 0, 1, 0, 0], tm: M = [1, 0, 0, 1, 0, 0], line: M = tm, font = '', size = 1, lead = 0, cs = 0, ws = 0, hs = 1;
  const bad = new Set<string>(); let f = '';
  ops.fnArray.forEach((op, i) => { if (op === O.setFont) f = ops.argsArray[i][0]; else if (op === O.showText) for (const g of ops.argsArray[i][0]) if (g?.fontChar && g.fontChar.charCodeAt(0) >= 0xe000 && g.fontChar.charCodeAt(0) < 0xe020) bad.add(f); });
  ops.fnArray.forEach((op, i) => {
    const a = ops.argsArray[i];
    if (op === O.save || op === O.paintFormXObjectBegin) { stack.push([ctm, font, size, lead, cs, ws, hs]); if (op === O.paintFormXObjectBegin && a?.[0]) ctm = mul(ctm, [...a[0]] as M); }
    else if ((op === O.restore || op === O.paintFormXObjectEnd) && stack.length) [ctm, font, size, lead, cs, ws, hs] = stack.pop();
    else if (op === O.transform) ctm = mul(ctm, a as M);
    else if (op === O.beginText) tm = line = [1, 0, 0, 1, 0, 0];
    else if (op === O.setFont) { font = a[0]; size = a[1]; }
    else if (op === O.setTextMatrix) { const m = a.length === 6 ? a : a[0]; tm = line = [m[0], m[1], m[2], m[3], m[4], m[5]]; }
    else if (op === O.moveText) tm = line = mul(line, [1, 0, 0, 1, a[0], a[1]]);
    else if (op === O.setLeadingMoveText) { lead = -a[1]; tm = line = mul(line, [1, 0, 0, 1, a[0], a[1]]); }
    else if (op === O.nextLine) tm = line = mul(line, [1, 0, 0, 1, 0, -Math.abs(lead)]);
    else if (op === O.setLeading) lead = a[0]; else if (op === O.setCharSpacing) cs = a[0]; else if (op === O.setWordSpacing) ws = a[0]; else if (op === O.setHScale) hs = a[0] / 100;
    else if (op === O.showText) {
      let str = '', from = mul(ctm, tm), x = 0; const start = () => { from = mul(ctm, mul(tm, [1, 0, 0, 1, x, 0])); };
      const flush = () => { if (str.trim()) { const to = mul(ctm, mul(tm, [1, 0, 0, 1, x, 0])); out.push({ x: from[4], y: from[5], w: to[4] - from[4], str }); } str = ''; };
      for (const g of a[0]) {
        if (typeof g === 'number') { const d = (-g / 1000) * size * hs; if (Math.abs(d) > size * 0.8) { flush(); x += d; start(); } else { if (d > size * 0.18) str += ' '; x += d; } continue; }
        if (!g) continue;
        str += bad.has(font) ? sign(font, g.fontChar.charCodeAt(0), g.width) : g.unicode; x += ((g.width / 1000) * size + cs + (g.isSpace ? ws : 0)) * hs;
      }
      flush(); tm = mul(tm, [1, 0, 0, 1, x, 0]);
    }
  });
  return out;
}
/** PDF metnini cihazda okur, dosya hiçbir yere gönderilmez. */
export async function readPdf(data: ArrayBuffer, password?: string): Promise<PdfDoc> {
  const [lib, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string)]);
  (globalThis as any).pdfjsWorker = worker;
  const doc = await lib.getDocument({ data: new Uint8Array(data), password, verbosity: 0 }).promise, O = lib.OPS as unknown as Record<string, number>;
  if (doc.numPages > 300) throw new Error('çok uzun');
  let pages: TextItem[][] = [];
  for (let n = 1; n <= doc.numPages; n++) pages.push((await (await doc.getPage(n)).getTextContent()).items.flatMap((i: any) => ('str' in i ? [{ x: i.transform[4], y: i.transform[5], w: i.width, str: i.str }] : [])));
  const all = pages.flat().map((i) => i.str).join(' '), pictures: Picture[] = [];
  if (all.trim().length < 40 && doc.numPages <= 40) {
    // Resimden oluşan belge. Aynı uzun resim her sayfada kaydırılarak gösteriliyorsa bir kez alınır.
    const seen = new Set<string>();
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), ops = await page.getOperatorList();
      for (const [i, op] of ops.fnArray.entries()) if (op === O.paintImageXObject) {
        const name = ops.argsArray[i][0], pic = await new Promise<Picture | null>((ok) => (name.startsWith('g_') ? page.commonObjs : page.objs).get(name, ok));
        if (!pic || pic.width < 500 || pic.width * pic.height > 40e6) continue;
        const key = `${pic.width}x${pic.height}`; if (seen.has(key) && pic.height > pic.width * 1.6) continue;
        seen.add(key); pictures.push(pic);
      }
    }
  } else if (/[\x00-\x08\x0e-\x1f]/.test(all)) {
    const signs = new Map<string, string>(), widths = new Map<string, number>();
    const sign = (font: string, code: number, width: number) => { const k = `${font}|${code}`; let c = signs.get(k); if (!c) { c = String.fromCharCode(0xe000 + signs.size); signs.set(k, c); widths.set(c, width); } return c; };
    const drawn: TextItem[][] = []; for (let n = 1; n <= doc.numPages; n++) drawn.push(drawnText(await (await doc.getPage(n)).getOperatorList(), O, sign));
    const fix = solveGlyphs(drawn.map((p) => joinRuns(p)).flat(), widths); pages = drawn.map((p) => p.map((i) => ({ ...i, str: fix(i.str) })));
  }
  return { pages, pictures };
}
/** Harf bulmak için: yan yana parçalar kelime bütünlüğünü korusun diye birleştirilir. */
function joinRuns(items: TextItem[]): string[] {
  const out: string[] = []; let last: TextItem | undefined, s = '';
  for (const i of items) { if (last && Math.abs(last.y - i.y) < 1 && i.x - last.x - last.w < 1 && i.x - last.x - last.w > -3) s += i.str; else { out.push(s); s = i.str; } last = i; }
  return [...out, s];
}
