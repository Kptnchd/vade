import { toKurus } from './number.ts';
import { validDate, iso } from '../domain/dates.ts';
import { norm } from '../domain/ledger.ts';
import type { TextItem } from './payslip.ts';
import type { Cell } from './xlsx.ts';

export interface Row { date: string; title: string; amount: number; kind: 'expense' | 'refund' | 'income' | 'payment'; installment?: { no: number; total: number }; sure: boolean; raw?: string; /** Belgedeki izi: aynı satır ikinci kez kaydedilmez */ ref?: string; card?: string; order?: string; /** Taksitli alışverişin toplamı */ whole?: number; person?: boolean; own?: string; toCard?: string; hint?: string; balance?: number }
export interface ParsedStatement { rows: Row[]; skipped: string[]; chainOk: boolean; cutDate?: string; total?: number; bank?: string; cards?: string[]; holder?: string; dueDate?: string; prev?: number; min?: number; rate?: number; /** Önceki borç + satırlar = dönem borcu */ exact?: boolean; diff?: number; /** Hesap hareketleri: ilk işlemden önceki ve son işlemden sonraki bakiye */ opening?: number; closing?: number; from?: string; to?: string }

/** Aynı yükseklikteki metin parçalarını soldan sağa tek satırda birleştirir. */
export function toLines(items: TextItem[]): string[] {
  const rows: { y: number; items: TextItem[] }[] = [];
  for (const i of [...items].filter((x) => x.str.trim()).sort((a, b) => b.y - a.y)) {
    const r = rows.at(-1);
    if (r && r.y - i.y <= 2.5) r.items.push(i); else rows.push({ y: i.y, items: [i] });
  }
  return rows.map((r) => {
    let out = '', end = 0, open = false;
    for (const i of r.items.sort((a, b) => a.x - b.x)) { out += (out && (open || i.x - end > 1 || /^\s/.test(i.str)) ? ' ' : '') + i.str.trim(); end = i.x + i.w; open = /\s$/.test(i.str); }
    return out;
  });
}
/** Tablo satırları sekmeyle ayrılmış metin olarak taşınır; boş hücreler korunur. */
export function csvLines(text: string): string[] {
  const t = text.replace(/^\uFEFF/, ''), first = t.split(/\r?\n/).slice(0, 15).join('\n');
  const sep = (['\t', ';', ','] as const).reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const rows: string[][] = [[]]; let cur = '', q = false;
  const cell = () => { rows.at(-1)!.push(cur.replace(/\s+/g, ' ').trim()); cur = ''; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"') { if (q && t[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (c === sep && !q) cell(); else if (c === '\n' && !q) { cell(); rows.push([]); } else if (c !== '\r') cur += c;
  }
  cell();
  return rows.filter((r) => r.some(Boolean)).map((r) => r.join('\t'));
}
export const cellLines = (rows: Cell[][]) => rows.filter((r) => r.some((c) => c.text)).map((r) => r.map((c) => (c.num === undefined ? c.text.replace(/\t/g, ' ') : Number.isInteger(c.num) ? String(c.num) : c.num.toFixed(2).replace('.', ','))).join('\t'));

/* ---------- Tarih ---------- */
const MON = ['oca', 'sub', 'mar', 'nis', 'may', 'haz', 'tem', 'agu', 'eyl', 'eki', 'kas', 'ara'];
const FULL = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)|^(\d{4})-(\d{2})-(\d{2})(?!\d)|^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]{3,8})\s+(\d{4})(?!\d)/;
const SHORT = /^(\d{1,2})[./](\d{1,2})(?=\s+\D)|^(\d{1,2})\s+(OCA|ŞUB|SUB|MAR|NİS|NIS|MAY|HAZ|TEM|AĞU|AGU|EYL|EKİ|EKI|KAS|ARA)[a-zçğıöşü]*(?=\s)/i;
const TIME = /^[T\s]*\d{1,2}:\d{2}(:\d{2})?(\.\d+)?Z?\s*/;
/** latest: belgede görülen en geç tam tarih. Yılsız tarihler ona göre tamamlanır. */
function takeDate(s: string, latest = ''): [string, string] | null {
  const m = FULL.exec(s); let d = '', len = 0;
  if (m) {
    const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y)); len = m[0].length;
    d = m[1] ? iso(year(m[3]), Number(m[2]), Number(m[1])) : m[4] ? iso(Number(m[4]), Number(m[5]), Number(m[6])) : iso(Number(m[9]), MON.indexOf(norm(m[8]).slice(0, 3)) + 1, Number(m[7]));
  } else if (latest) {
    const k = SHORT.exec(s); if (!k) return null; len = k[0].length;
    const mo = k[1] ? Number(k[2]) : MON.indexOf(norm(k[4]).slice(0, 3)) + 1, da = Number(k[1] ?? k[3]), y = Number(latest.slice(0, 4));
    d = iso(y, mo, da); if (d > latest) d = iso(y - 1, mo, da);
  }
  return validDate(d) && d >= '1950' && d < '2100' ? [d, s.slice(len).replace(TIME, '').trim()] : null;
}

/* ---------- Tutar ve taksit ---------- */
const MONEY = /(?<![\d.,/])([+\-−]?\s?\d{1,3}(?:\.\d{3})*,\d{2}|[+\-−]?\s?\d+,\d{2}|[+\-−]?\d{1,3}(?:,\d{3})+\.\d{2})\s*([+-](?!\s?\d))?\s*(TL|TRY|₺)?(?![\d,])/g;
const FX = 'USD|EUR|GBP|CHF|SAR|JPY|AED|RUB|SEK|NOK|DKK|CAD|AUD|KWD|QAR|\\$|€|£';
const FXAMOUNT = new RegExp(`(?:(?:${FX})\\s*\\d[\\d.]*[.,]\\d{2}|\\d[\\d.,]*[.,]\\d{2}\\s*(?:${FX}))(?![\\w])`, 'g');
const PLAN = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 18, 20, 24, 30, 36]);
function takeInstallment(s: string): { rest: string; inst?: Row['installment']; vague: boolean } {
  const word = /\(?(\d{1,2})\s*\/\s*(\d{1,2})\s*\)?\s*\.?\s*(?:taksi[dt]\S*|tks\.?)|(\d{1,2})\.\s*taksit\S*\s*\/\s*(\d{1,2})|taksit\S*\s*:?\s*\(?(\d{1,2})\s*\/\s*(\d{1,2})\)?/i.exec(s);
  const tail = word ? null : /\s\(?(\d{1,2})\s*\/\s*(\d{1,2})\)?$/.exec(s), m = word ?? tail;
  if (m) {
    const no = Number(m[1] ?? m[3] ?? m[5]), total = Number(m[2] ?? m[4] ?? m[6]), odd = !word && (!PLAN.has(total) || (no === 7 && total === 24));
    if (no >= 1 && no <= total && total >= 2 && total <= 60 && !odd) return { rest: s.replace(m[0], ' ').replace(/\s+/g, ' ').trim(), inst: { no, total }, vague: false };
  }
  return { rest: s, vague: /\btaksit/i.test(s) };
}
const SUMMARY = /^(onceki |bir onceki |toplam |son |guncel |kalan )*(donem|ekstre|hesap ozeti|hesap)( ici)? borc|asgari|^(genel |ara |sayfa )?toplam(i)?\b(?! (gida|market|enerj))|^devreden|^devir\b|itibariyla|itibari ile|^(acilis |kapanis |son |donem sonu )?bakiye|limit(i|iniz)?$|son odeme tarih|hesap kesim|kesim tarih/;
const PAYMENT = /odeme(niz|si|n)?\b|tesekkur|tahsilat/, SERVICE = /hizmet|iyzico|paytr|otomatik|sipay|param\b|papara|fatura/;
type Raw = { date: string; title: string; v: number; signed: boolean; split?: boolean; balance?: number; installment?: Row['installment']; sure: boolean; line: string; raw?: string };

/** Bozuk bir dosyadaki aşırı uzun satır ve rakam dizileri okuyucuyu kilitlemesin. Bir IBAN 26 karakterdir. */
const tame = (l: string) => l.slice(0, 2000).replace(/[\d.,]{40,}/g, ' ').replace(/ {2,}/g, ' ');
export const MAX_LINES = 10_000;
export function parseStatement(input: string[], type: 'bank' | 'credit' | 'prepaid'): ParsedStatement {
  const lines = input.slice(0, MAX_LINES).map(tame);
  const skipped: string[] = [], raw: Raw[] = [];
  const dates = lines.flatMap((l) => [...l.matchAll(/(?<!\d)(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{2}-\d{2})(?!\d)/g)].map((m) => takeDate(m[1])?.[0] ?? '')).filter(Boolean).sort(), latest = dates.at(-1) ?? '';
  let cutDate: string | undefined, total: number | undefined;
  lines.forEach((l, i) => {
    const n = norm(l);
    if (!cutDate && /(hesap )?kesim tarihi|ekstre tarihi|hesap ozeti tarihi/.test(n) && !/sonraki|gelecek/.test(n)) for (const part of [l, lines[i + 1] ?? '']) { const m = /(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]{3,8}\s+\d{4})/.exec(part), d = m && takeDate(m[1]); if (d) { cutDate = d[0]; break; } }
    if (total === undefined && /(donem|ekstre|hesap ozeti) borcu|toplam borc/.test(n) && !/onceki|asgari|gecen/.test(n)) { const m = [...l.replace(FXAMOUNT, ' ').matchAll(MONEY)].at(-1); if (m) total = toKurus(m[1].replace(/\s/g, '')) ?? undefined; }
  });
  const fee = (s: string) => (type === 'bank' ? s.replace(/^(?:[A-Z]{1,3}\d{3,}|\d{4,})\s+(?=\S)/, '') : s);

  /* Tablo (CSV, Excel): sütun başlıkları kullanılır */
  const table = lines.map((l) => l.split('\t').map((c) => c.trim())), H = table.findIndex((r) => r.length >= 3 && r.some((c) => /tarih/.test(norm(c))) && r.some((c) => /tutar|borc|alacak|miktar/.test(norm(c))));
  if (H >= 0) {
    const h = table[H].map(norm), find = (...res: RegExp[]) => { for (const r of res) { const i = h.findIndex((c) => r.test(c)); if (i >= 0) return i; } return -1; };
    const cDate = find(/islem tarih/, /^tarih/, /tarih/), cBal = find(/bakiye/), cOut = find(/^borc/, /cekilen|cikan|harcama tutar/), cIn = find(/^alacak/, /yatan|giren|yuklenen/);
    const cAmt = find(/^(islem )?tutar( tl| try)?$/, /tutar.*(tl|try)|(tl|try).*tutar/, /^(?!.*(doviz|orijinal|bakiye|puan|bonus)).*tutar/, /miktar/), cInst = find(/taksit/);
    const cTitle = find(/aciklama/, /isyeri|is yeri|magaza/, /islem$|detay|islem tipi/);
    for (const r of table.slice(H + 1)) {
      const line = r.filter(Boolean).join(' '), d = takeDate(r[cDate] ?? '', latest);
      if (!d) { if (r[cDate] && r.some((c, i) => i !== cDate && toKurus(c))) skipped.push(line); continue; }
      const read = (i: number) => (i < 0 || !r[i] ? 0 : toKurus(r[i].replace(/^\((.*)\)$/, '-$1').replace(/^(.*\d)\s*-$/, '-$1').replace(/\+/g, '')));
      const o = read(cOut), n = read(cIn), a = read(cAmt), t = takeInstallment(`${fee(cTitle >= 0 ? r[cTitle] ?? '' : r.filter((c, i) => i !== cDate && c && toKurus(c) === null).join(' '))}${cInst >= 0 && r[cInst] ? ` ${r[cInst]} taksit` : ''}`);
      const split = cOut >= 0 || cIn >= 0, v = split && (o || n) ? Math.abs(n ?? 0) - Math.abs(o ?? 0) : a;
      if (SUMMARY.test(norm(t.rest))) continue;
      if (!v || !t.rest) { skipped.push(line); continue; }
      const plus = /\+/.test(r[cAmt] ?? '');
      raw.push({ date: d[0], title: t.rest, v, signed: split || v < 0 || plus, split: split && !!(o || n), balance: cBal >= 0 && r[cBal] ? toKurus(r[cBal]) ?? undefined : undefined, installment: t.inst, sure: !t.vague, line, raw: cTitle >= 0 ? r[cTitle] : undefined });
    }
  } else lines.forEach((full) => {
    const isTable = full.includes('\t'), line = full.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim();
    const start = line.replace(/^\d{1,3}\s+(?=\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/, ''), d = takeDate(start, latest);
    if (!d) {
      const t = /islemin|taksi[dt]/i.test(norm(line)) ? takeInstallment(line) : null, prev = raw.at(-1);
      if (t?.inst && prev && !prev.installment) prev.installment = t.inst;
      else if (/^\d{1,2}([./]\d{1,2}|\s+[A-ZÇĞİÖŞÜ]{3})\s/.test(start) && [...start.matchAll(MONEY)].length) skipped.push(line);
      return;
    }
    let rest = d[1]; const second = takeDate(rest); if (second) rest = second[1];
    if (isTable) rest = rest.replace(/(?<=^|\s)([+-]\d+)(?=\s|$)/g, '$1,00').replace(/(?<=\s)(\d+)\.(\d{2})(?=\s|$)/g, '$1,$2');
    const clean = rest.replace(FXAMOUNT, ' ').replace(/\d[\d.]*,\d{2}\s*(?:TL|TRY)?\s*(?=[iİ][şsŞS]lemin)/gi, ' ').replace(/[iİ][şsŞS]lemin/gi, ' ');
    const found = [...clean.matchAll(MONEY)];
    const bare = found.length ? `${clean.slice(0, found[0].index)} ${found.map((f, i) => clean.slice(f.index! + f[0].length, found[i + 1]?.index)).join(' ')}` : clean;
    const t = takeInstallment(bare.replace(/(?<=\s)(?:TL|TRY|₺)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()), title = fee(t.rest);
    if (SUMMARY.test(norm(title))) return;
    const nums = found.map((f) => { const v = toKurus(f[1].replace(/\s/g, '')) ?? 0; return { v: f[2] === '-' ? -Math.abs(v) : v, plus: f[2] === '+' || f[1].trim().startsWith('+') }; });
    if (!nums.length || !title) { skipped.push(line); return; }
    let v: number, signed: boolean, bal: number | undefined, sure = !t.vague;
    if (type === 'credit') { const nz = nums.filter((n) => n.v); if (!nz.length) { skipped.push(line); return; } v = nz[0].v; signed = v < 0 || nz[0].plus; if (nz[0].plus) v = Math.abs(v); sure &&= nz.length === 1; if (nz[0].plus || v < 0) v = Math.abs(v); else v = -v; }
    else {
      if (nums.length >= 3 && nums.at(-3)!.v * nums.at(-2)!.v === 0 && nums.at(-3)!.v !== nums.at(-2)!.v) { v = Math.abs(nums.at(-2)!.v) - Math.abs(nums.at(-3)!.v); signed = true; bal = nums.at(-1)!.v; }
      else { const a = nums.length > 1 ? nums.at(-2)! : nums[0]; v = a.v; signed = v < 0 || a.plus; bal = nums.length > 1 ? nums.at(-1)!.v : undefined; }
      if (!v) { skipped.push(line); return; }
    }
    raw.push({ date: d[0], title, v, signed, balance: bal, installment: t.inst, sure, line });
  });

  /* Hesap hareketleri: ardışık bakiyeler tutarı ve yönü doğrular */
  const agrees = (dir: 1 | -1, i: number) => { const p = raw[i - dir], r = raw[i]; return !!p && r.balance !== undefined && p.balance !== undefined && Math.abs(Math.abs(r.balance - p.balance) - Math.abs(r.v)) <= 1; };
  const score = (dir: 1 | -1) => raw.reduce((n, _, i) => n + Number(agrees(dir, i)), 0), up = score(1), down = score(-1), dir = up >= down ? 1 : -1, best = Math.max(up, down);
  const chained = type !== 'credit' && raw.length > 1 && best >= Math.max(1, (raw.length - 1) * 0.6);
  const tableCard = type === 'credit' && H >= 0;
  const negative = tableCard && raw.filter((r) => !r.split && r.v < 0).length * 2 > raw.length; // harcamayı eksi yazan döküm
  const rows = raw.map((r, i): Row => {
    const n = norm(r.title), row = { date: r.date, title: r.title, sure: r.sure, raw: r.raw ?? r.title, balance: r.balance };
    if (type === 'credit') {
      // Metin satırında gelen para artıdır. Tabloda işaret yoksa harcama sayılır.
      const back = tableCard && !r.split ? r.v < 0 !== negative : r.signed && r.v > 0;
      const pays = /tesekkur|kart\w* (borc\w* )?(odeme|tahsil)/.test(n) || (back && PAYMENT.test(n) && !SERVICE.test(n));
      const kind = pays ? 'payment' : back || /\biade\b|\biptal\b/.test(n) ? 'refund' : 'expense';
      return { ...row, amount: Math.abs(r.v), kind, installment: kind === 'expense' ? r.installment : undefined, sure: r.sure && (kind !== 'refund' || back) };
    }
    let v = r.v, sure = r.signed && r.sure;
    if (chained) { if (agrees(dir, i)) { v = r.balance! - raw[i - dir].balance!; sure = true; } else if (!r.signed) { v = /yukleme|gelen|maas|\biade\b|iptal/.test(n) ? Math.abs(v) : -Math.abs(v); sure = false; } }
    else if (!r.signed) { v = /yukleme|gelen|maas|\biade\b|iptal/.test(n) ? Math.abs(v) : -Math.abs(v); sure = false; }
    return { ...row, amount: Math.abs(v), kind: v < 0 ? 'expense' : /\biade\b|iptal/.test(n) ? 'refund' : 'income', sure };
  });
  return { rows, skipped, chainOk: chained && raw.every((r, i) => agrees(dir, i) || !raw[i - dir]), cutDate, total };
}
