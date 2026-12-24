/** Bağımlılık olmadan .xlsx okur. Her hücre metin, sayı ya da tarih olarak döner. */
export interface Cell { text: string; num?: number }
const MAX = 40e6, MAX_CELLS = 300_000, clean = (s: string) => s.slice(0, 2000).replace(/\s+/g, ' ').trim().slice(0, 500);
const u16 = (d: DataView, o: number) => d.getUint16(o, true), u32 = (d: DataView, o: number) => d.getUint32(o, true);
async function unzip(buf: ArrayBuffer): Promise<(name: string) => Promise<string | null>> {
  const d = new DataView(buf); let e = buf.byteLength - 22;
  while (e >= 0 && u32(d, e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip değil');
  const files = new Map<string, { method: number; size: number; full: number; at: number }>();
  for (let i = 0, o = u32(d, e + 16); i < u16(d, e + 10); i++) {
    if (u32(d, o) !== 0x02014b50) throw new Error('bozuk zip');
    const n = u16(d, o + 28), name = new TextDecoder().decode(new Uint8Array(buf, o + 46, n));
    files.set(name.replace(/^\//, ''), { method: u16(d, o + 10), size: u32(d, o + 20), full: u32(d, o + 24), at: u32(d, o + 42) });
    o += 46 + n + u16(d, o + 30) + u16(d, o + 32);
  }
  return async (name) => {
    const f = files.get(name); if (!f) return null;
    const from = f.at + 30 + u16(d, f.at + 26) + u16(d, f.at + 28), raw = new Uint8Array(buf, from, f.size);
    if (f.method === 0) return new TextDecoder().decode(raw);
    if (f.method !== 8) throw new Error('desteklenmeyen sıkıştırma');
    // Başlıkta yazan boyuta güvenilmez, açılan bayt sayılır.
    const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), dec = new TextDecoder(); let out = '', n = 0;
    for (;;) { const { done, value } = await r.read(); if (done) return out + dec.decode(); n += value.length; if (n > MAX) { r.cancel().catch(() => {}); throw new Error('dosya çok büyük'); } out += dec.decode(value, { stream: true }); }
  };
}
const unesc = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, c: string) => (c[0] === '#' ? String.fromCodePoint(c[1].toLowerCase() === 'x' ? parseInt(c.slice(2), 16) : Number(c.slice(1))) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[c.toLowerCase()]));
/** Etiketleri baştan sona bir kez geçerek okur; kapanmayan etiketler uygulamayı kilitleyemez. */
function* blocks(x: string, tag: string): Generator<[string, string]> {
  let open: { a: string; at: number } | null = null;
  for (const m of x.matchAll(new RegExp(`<(/?)(?:\\w+:)?${tag}(?=[\\s/>])([^<>]*)>`, 'g'))) {
    if (m[1]) { if (open) yield [open.a, x.slice(open.at, m.index)]; open = null; } else if (!open) { if (m[2].endsWith('/')) yield [m[2], '']; else open = { a: m[2], at: m.index! + m[0].length }; }
  }
}
function texts(x: string): string {
  let out = '', from = -1, skip = false;
  for (const m of x.matchAll(/<(\/?)(?:\w+:)?(rPh|t)(?=[\s/>])([^<>]*)>/g)) {
    if (m[2] === 'rPh') skip = !m[1] && !m[3].endsWith('/'); else if (!m[1]) from = m[3].endsWith('/') ? -1 : m.index! + m[0].length; else if (from >= 0) { if (!skip) out += unesc(x.slice(from, m.index)); from = -1; }
  }
  return out;
}
const attr = (tag: string, n: string) => new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(tag)?.[1];
const col = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const serial = (n: number, d1904: boolean) => { const t = new Date(Date.UTC(1899, 11, 30) + (Math.floor(n) + (d1904 ? 1462 : 0)) * 864e5); return `${String(t.getUTCDate()).padStart(2, '0')}.${String(t.getUTCMonth() + 1).padStart(2, '0')}.${t.getUTCFullYear()}`; };
export async function readXlsx(buf: ArrayBuffer): Promise<Cell[][]> {
  const get = await unzip(buf);
  const shared = [...blocks((await get('xl/sharedStrings.xml')) ?? '', 'si')].map(([, x]) => clean(texts(x)));
  const st = (await get('xl/styles.xml')) ?? '', custom = new Map([...st.matchAll(/<(?:\w+:)?numFmt\s([^<>]*)>/g)].map((m) => [attr(m[1], 'numFmtId'), unesc((attr(m[1], 'formatCode') ?? '').slice(0, 300))]));
  const xfs = blocks(st, 'cellXfs').next().value?.[1] ?? '';
  const isDate = [...xfs.matchAll(/<(?:\w+:)?xf\s([^<>]*)>/g)].map((m: RegExpMatchArray) => { const id = attr(m[1], 'numFmtId') ?? '0', n = Number(id), f = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); return (n >= 14 && n <= 17) || n === 22 || /y|d/i.test(f); });
  const wb = (await get('xl/workbook.xml')) ?? '', d1904 = /date1904="(1|true)"/.test(wb);
  const rid = attr(/<(?:\w+:)?sheet\s([^<>]*)>/.exec(wb)?.[1] ?? '', 'r:id'), rels = (await get('xl/_rels/workbook.xml.rels')) ?? '';
  const target = [...rels.matchAll(/<Relationship\s([^<>]*)>/g)].find((m) => attr(m[1], 'Id') === rid);
  const path = target ? attr(target[1], 'Target')!.replace(/^\/(xl\/)?/, '').replace(/^xl\//, '') : 'worksheets/sheet1.xml';
  const sheet = await get(`xl/${path}`); if (!sheet) throw new Error('sayfa yok');
  let cells = 0; const rows: Cell[][] = [];
  for (const [, row] of blocks(sheet, 'row')) {
    const out: Cell[] = []; let k = 0;
    for (const [a, inner] of blocks(row, 'c')) {
      if (++cells > MAX_CELLS) throw new Error('dosya çok büyük');
      const ref = attr(a, 'r'), t = attr(a, 't'), i = ref ? col(ref) : k; k = i + 1;
      if (!(i >= 0 && i <= 200)) continue;
      const v: string | undefined = blocks(inner, 'v').next().value?.[1];
      let c: Cell = { text: '' };
      if (t === 's') c = { text: shared[Number(v)] ?? '' }; else if (t === 'inlineStr') c = { text: clean(texts(inner)) }; else if (t === 'str' || t === 'd') c = { text: clean(unesc(v ?? '')) };
      else if (v !== undefined && t !== 'b' && t !== 'e') { const n = Number(v); c = isDate[Number(attr(a, 's') ?? -1)] ? { text: serial(n, d1904) } : { text: clean(v), num: n }; }
      out[i] = c;
    }
    rows.push(Array.from(out, (c) => c ?? { text: '' }));
  }
  return rows;
}
/** Bankaların .xls diye verdiği HTML tabloları */
export function readHtmlTable(html: string): Cell[][] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('tr')].map((r) => [...r.children].map((c) => ({ text: clean(c.textContent ?? '') })));
}
