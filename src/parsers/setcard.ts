import { iso, validDate } from '../domain/dates.ts';

/** Setcard işlem geçmişi ekran görüntüsünden okunan tek işlem. Tutarlar kuruştur. */
export interface Shot { date: string; time: string; title: string; amount: number; kind: 'expense' | 'refund'; sure: boolean }
export interface ShotRead { lines: string[]; shots: Shot[]; loads: number; skipped: number }

/* Yazı tanıma tarih noktalarını ve boşlukları düşürebilir: "05.03.2031 12:00" bazen "05032031 12:00" olur. */
const ANCHOR = /(\d[\d.\s]{6,12}\d)\s+(\d{1,2}\s?[:.]\s?\d{2})(?!\d)/;
const AMOUNT = /(\d[\d.]*,\d{2})(?=[^\d,]*$)/;
const TYPE_WORD = /SETPARA|HARCAMA/i;

/** Tarih, sekiz hanelik gün-ay-yıl olarak okunur. Başta kalan gürültü rakamları (ör. "3 05032031") atılır. Dokuz haneyse bir fazla rakam atılır; sonuç tek ise kabul edilir. */
export function dateOf(raw: string): string | undefined {
  const tokens = raw.trim().split(/\s+/).filter((t) => /\d/.test(t)), d = (tokens.at(-1) ?? '').replace(/\D/g, ''), found = new Set<string>();
  const take = (s: string) => {
    if (s.length !== 8 || !s.startsWith('20', 4)) return;
    const v = iso(Number(s.slice(4)), Number(s.slice(2, 4)), Number(s.slice(0, 2)));
    if (validDate(v)) found.add(v);
  };
  if (d.length === 8) take(d);
  else if (d.length === 9) {
    // Fazla rakam genelde bir komşusunun tekrarıdır; önce onları dene, olmazsa hepsini.
    for (let k = 0; k < 9; k++) if (d[k] === d[k - 1] || d[k] === d[k + 1]) take(d.slice(0, k) + d.slice(k + 1));
    if (found.size !== 1) for (let k = 0; k < 9; k++) take(d.slice(0, k) + d.slice(k + 1));
  }
  return found.size === 1 ? [...found][0] : undefined;
}

/** Tutar kuruş olarak. Para birimi işareti yazı tanımada genelde "6" olarak okunur ve tutarın önüne yapışır. "5.222,00" gibi işaretle karışmış tutarlar emin değildir. */
export function amountOf(line: string): { k: number; sure: boolean } | undefined {
  const m = AMOUNT.exec(line);
  if (!m) return undefined;
  let t = m[1], sure = true;
  const at = m.index, glyph = at === 0 || /\s/.test(line[at - 1]);
  if (t.includes('.')) {
    const g = t.split('.')[0];
    if (g.length === 2 && /^[68]/.test(g)) t = t.slice(1);
    else if (g.length === 1 && glyph) sure = false;
  } else if (glyph) t = t.slice(1);
  const k = Math.round(Number(t.replace(/\./g, '').replace(',', '.')) * 100);
  return Number.isFinite(k) && k > 0 ? { k, sure } : undefined;
}

/** Başlık: yalnızca büyük harfli, anlamlı kelimeler. Yazı tanımanın küçük harfli gürültüsü atılır. */
function titleOf(lines: string[]): string {
  return lines.map((l) => l.replace(AMOUNT, ' ')).join(' ').split(/\s+/)
    .filter((t) => t.length >= 3 && /[A-ZÇĞİÖŞÜ]{2,}|\)$/.test(t) && !TYPE_WORD.test(t)).join(' ').trim();
}

/** Bir ekran görüntüsünün satırlarını işlemlere ayırır. Her işlemin tarih-saat satırı kendi bloğunun sonundadır; tarihi okunamasa bile blok sınırıdır. */
function screen(lines: string[]): { shots: Shot[]; loads: number; skipped: number } {
  const anchors: { i: number; date?: string; time: string }[] = [];
  lines.forEach((l, i) => { const m = ANCHOR.exec(l); if (m) anchors.push({ i, date: dateOf(m[1]), time: m[2].replace(/\s/g, '').replace('.', ':') }); });
  const shots: Shot[] = []; let loads = 0, skipped = 0, prev = -1;
  for (const a of anchors) {
    const block = lines.slice(prev + 1, a.i), word = lines[a.i];
    prev = a.i;
    if (/y.kleme/i.test(word)) { loads++; continue; }
    const got = block.map(amountOf).find((x) => x !== undefined), base = titleOf(block);
    if (!a.date || !got || !base) { skipped++; continue; }
    const { k: amount, sure } = got;
    if (/setpara/i.test(word)) shots.push({ date: a.date, time: a.time, title: `${base} SETPARA iade`, amount, kind: 'refund', sure });
    else if (/[İIi]ptal/i.test(word)) shots.push({ date: a.date, time: a.time, title: `${base} iptal`, amount, kind: 'refund', sure });
    else shots.push({ date: a.date, time: a.time, title: base, amount, kind: 'expense', sure });
  }
  return { shots, loads, skipped };
}

const dmy = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const money = (k: number) => (k / 100).toFixed(2).replace('.', ',');

/** Birden çok ekran görüntüsünü birleştirir. Üst üste binen ekranlardaki aynı işlem bir kez sayılır. */
export function setcardRows(screens: string[][]): ShotRead {
  const seen = new Map<string, Shot>(); let loads = 0, skipped = 0;
  for (const lines of screens) {
    const r = screen(lines); loads += r.loads; skipped += r.skipped;
    for (const s of r.shots) { const k = `${s.date} ${s.time} ${s.amount} ${s.kind}`; if (!seen.has(k)) seen.set(k, s); }
  }
  const shots = [...seen.values()].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  // İşareti olmayan tutar, bu satırın emin olunmadığını Vade'ye bildirir: ekranda uyarı olarak çıkar.
  const lines = shots.map((s) => `${dmy(s.date)}\t${s.title}\t${!s.sure ? '' : s.kind === 'refund' ? '+' : '-'}${money(s.amount)}`);
  return { lines, shots, loads, skipped };
}
