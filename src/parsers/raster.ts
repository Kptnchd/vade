/** Resimden oluşan hesap dökümünde tabloyu piksellerden bulur. Yazı tanıma her sütunu ayrı okur. */
export interface Gray { width: number; height: number; px: Uint8Array }
export function toGray(data: Uint8Array | Uint8ClampedArray, width: number, height: number): Gray {
  const n = width * height, step = Math.round(data.length / n), px = new Uint8Array(n);
  if (step < 1) throw new Error('resim biçimi');
  for (let i = 0, j = 0; i < n; i++, j += step) px[i] = step >= 3 ? (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8 : data[j];
  return { width, height, px };
}
/** Parçayı büyütüp leptonica'nın okuduğu yalın PGM biçiminde verir. */
export function crop(g: Gray, x0: number, y0: number, x1: number, y1: number, k = 2, pad = 12): Uint8Array {
  const w = Math.round((x1 - x0) * k), h = Math.round((y1 - y0) * k), W = w + pad * 2, H = h + pad * 2, head = new TextEncoder().encode(`P5\n${W} ${H}\n255\n`), out = new Uint8Array(head.length + W * H).fill(255); out.set(head);
  const at = (x: number, y: number) => g.px[Math.min(g.height - 1, Math.max(0, y)) * g.width + Math.min(g.width - 1, Math.max(0, x))];
  // Keskin büyütme (Catmull-Rom): küçük rakamların ayrıntısı kalır.
  const cubic = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const rows = new Map<number, Float32Array>(), row = (y: number) => { let r = rows.get(y); if (!r) { r = new Float32Array(w); for (let x = 0; x < w; x++) { const sx = x0 + (x + 0.5) / k - 0.5, i = Math.floor(sx); r[x] = cubic(at(i - 1, y), at(i, y), at(i + 1, y), at(i + 2, y), sx - i); } rows.set(y, r); rows.delete(y - 6); } return r; };
  for (let y = 0; y < h; y++) { const sy = y0 + (y + 0.5) / k - 0.5, i = Math.floor(sy), a = row(i - 1), b = row(i), c = row(i + 1), d = row(i + 2), t = sy - i, o = head.length + (y + pad) * W + pad; for (let x = 0; x < w; x++) out[o + x] = Math.max(0, Math.min(255, Math.round(cubic(a[x], b[x], c[x], d[x], t)))); }
  return out;
}
export interface Layout { top: number; bottom: number; columns: [number, number][] }
/** Gri başlık şeridini ve içindeki kelimelerin yerini bulur. */
export function findTable(g: Gray): Layout | null {
  let y0 = -1, y1 = -1, left = 0, right = 0;
  for (let y = 0; y < g.height; y++) {
    let n = 0, a = -1, b = 0; for (let x = 0; x < g.width; x++) { const v = g.px[y * g.width + x]; if (v > 170 && v < 238) { n++; if (a < 0) a = x; b = x; } }
    if (n > g.width * 0.55) { if (y0 < 0) y0 = y; y1 = y; left = a; right = b; } else if (y0 >= 0) { if (y1 - y0 >= 9) break; y0 = -1; }
  }
  if (y0 < 0 || y1 - y0 < 9) return null;
  const dark: number[] = []; for (let x = left + 3; x < right - 2; x++) { let n = 0; for (let y = y0 + 3; y < y1 - 2; y++) if (g.px[y * g.width + x] < 110) n++; if (n) dark.push(x); }
  const starts: number[] = []; const gap = g.width * 0.012; dark.forEach((x, i) => { if (!i || x - dark[i - 1] > gap) starts.push(x); });
  if (starts.length < 3 || starts.length > 9) return null;
  const pad = Math.round(g.width * 0.006);
  return { top: y1 + 1, bottom: g.height, columns: starts.map((x, i) => [Math.max(0, x - pad), (starts[i + 1] ?? right + 1) - pad]) };
}
export interface Piece { y: number; h: number; text: string }
const digits = (s: string) => s.replace(/[^\d]/g, '');
/** Okunan sayının olası hâlleri: kendisi, sonra bir rakam fazlası atılmış hâlleri */
const options = (s: string): number[] => { const d = digits(s), neg = /^[^\d]*[-–−—]/.test(s) ? -1 : 1; if (d.length < 3 || d.length > 12) return []; return [...new Set([d, ...Array.from(d, (_, i) => d.slice(0, i) + d.slice(i + 1)).filter((x) => x.length >= 3)].map((x) => neg * Number(x)))]; };
/** Tutar ve bakiye sütunları birbirini doğrular: yanlış okunan rakam komşu bakiyelerden bulunur. Çözülemeyen satır null kalır. */
export function solveChain(amounts: string[], balances: string[]): { amount: number; balance: number }[] | null {
  const n = amounts.length, A = amounts.map(options), B = balances.map(options); if (n < 2 || balances.length !== n) return null;
  const tryDir = (dir: 1 | -1) => {
    // dir 1: en yeni işlem üstte. bakiye[i] = bakiye[i+1] + tutar[i]
    const a: (number | null)[] = Array(n).fill(null), b: (number | null)[] = Array(n).fill(null); let sure = 0;
    const pair = (i: number) => (dir === 1 ? [i, i + 1] : [i, i - 1]);
    for (let i = 0; i < n; i++) { const [x, y] = pair(i); if (y < 0 || y >= n) continue; done: for (const [ia, va] of A[i].entries()) for (const [ib, vb] of B[x].entries()) for (const [ic, vc] of B[y].entries()) if ((ia ? 1 : 0) + (ib ? 1 : 0) + (ic ? 1 : 0) <= 1 && vb === vc + va) { if (b[x] === null || b[x] === vb) { a[i] = va; b[x] = vb; if (b[y] === null) b[y] = vc; sure++; } break done; } }
    for (let turn = 0; turn < 4; turn++) for (let i = 0; i < n; i++) { const [x, y] = pair(i); if (y < 0 || y >= n) { if (a[i] === null && A[i].length) a[i] = A[i][0]; continue; } if (b[x] !== null && b[y] !== null) a[i] = b[x]! - b[y]!; else if (a[i] === null && b[x] === null && b[y] === null) continue; else if (A[i].length && b[y] !== null) { a[i] = a[i] ?? A[i][0]; b[x] = b[y]! + a[i]!; } else if (A[i].length && b[x] !== null) { a[i] = a[i] ?? A[i][0]; b[y] = b[x]! - a[i]!; } }
    return { a, b, sure };
  };
  const d = tryDir(1), u = tryDir(-1), best = d.sure >= u.sure ? d : u;
  if (best.sure < (n - 1) * 0.6 || best.a.some((x) => x === null) || best.b.some((x) => x === null)) return null;
  return best.a.map((amount, i) => ({ amount: amount!, balance: best.b[i]! }));
}
