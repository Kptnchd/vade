import { iso, monthOf, validDate } from '../domain/dates.ts';
import { norm } from '../domain/ledger.ts';
import { merchant } from './merchant.ts';
import type { ParsedStatement, Row } from './statement.ts';

const MONTHS = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
const dmy = (s?: string) => { const m = /(\d{2})[./](\d{2})[./](\d{4})/.exec(s ?? ''), d = m ? iso(Number(m[3]), Number(m[2]), Number(m[1])) : ''; return validDate(d) ? d : undefined; };
const wordDate = (s?: string) => { const m = /(\d{1,2})\s+(\S+)\s+(\d{4})/.exec(s ?? ''), d = m ? iso(Number(m[3]), MONTHS.indexOf(norm(m[2])) + 1, Number(m[1])) : ''; return validDate(d) ? d : undefined; };
const us = (s: string) => Math.round(Number(s.replace(/,/g, '')) * 100), tr = (s: string) => Math.round(Number(s.replace(/\./g, '').replace(',', '.')) * 100);
/** Aynı ekstre yeniden yüklenirse satırı tanıtan iz. Aynı gün aynı tutarda iki alışveriş sıra numarasıyla ayrılır. */
function sign(rows: Row[], bank: string, cut: string) {
  const n = new Map<string, number>();
  for (const r of rows) { const k = [bank, cut, r.card ?? '', r.date, r.kind, r.amount, norm(r.raw ?? r.title), r.installment ? `${r.installment.no}/${r.installment.total}` : ''].join('|'), i = (n.get(k) ?? 0) + 1; n.set(k, i); r.ref = i > 1 ? `${k}#${i}` : k; }
}
const signed = (r: Row) => (r.kind === 'expense' ? r.amount : -r.amount);
function finish(p: Omit<ParsedStatement, 'exact' | 'chainOk'>): ParsedStatement {
  sign(p.rows, p.bank!, p.cutDate!);
  const diff = p.total! - p.prev! - p.rows.reduce((n, r) => n + signed(r), 0);
  return { ...p, chainOk: false, exact: diff === 0, diff };
}

/* ---------- QNB kredi kartı ---------- */
const QNB_ROW = /(?:^|\s)(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s+(-?[\d,]+\.\d{2})(?:\s+(\d{1,2})\/(\d{1,2}))?(?:\s+-?[\d,]+)?$/;
function qnb(lines: string[]): ParsedStatement | null {
  const all = lines.join('\n'), get = (r: RegExp) => r.exec(all)?.[1];
  const cut = dmy(get(/Hesap Kesim Tarihi\s*:\s*(\S+)/)), total = get(/Dönem Borcu\s*:\s*(-?[\d,]+\.\d{2})/), prev = get(/Dönem Bakiyeniz\s+(-?[\d,]+\.\d{2})/);
  if (!cut || total === undefined || prev === undefined) return null;
  const rows: Row[] = [], cards: string[] = []; let card = '', on = false;
  for (const l of lines) {
    if (/Dönem Bakiyeniz/.test(l)) { on = true; continue; } if (/^Genel Toplam/.test(l)) break;
    const c = /(?:ASIL|SANAL|EK) KART\s*:.*?(\d{4})(?:\s|$)(?!\*)/.exec(l.replace(/\d{4} \d{2}\*\* \*{4}/, '')); if (c) { card = c[1]; if (!cards.includes(card)) cards.push(card); continue; }
    const code = /sipariş kodu:\s*(\S+)/.exec(l)?.[1]; if (code && rows.length && !rows.at(-1)!.order) rows.at(-1)!.order = code;
    const m = on && !code ? QNB_ROW.exec(l) : null, date = m && dmy(m[1]); if (!m || !date) continue;
    const v = us(m[3]), pays = /^Ödeme\s*-/.test(m[2]), inst = m[4] ? { no: Number(m[4]), total: Number(m[5]) } : undefined;
    rows.push({ date, raw: m[2], title: pays ? 'Kart ödemesi' : merchant(m[2]), amount: Math.abs(v), kind: pays ? 'payment' : v < 0 ? 'refund' : 'expense', installment: inst && v > 0 && inst.total > 1 ? inst : undefined, card, sure: true });
  }
  return finish({ rows, skipped: [], bank: 'QNB', cards, holder: get(/Sn\.\s+(.+?)$/m), cutDate: cut, dueDate: wordDate(get(/Son Ödeme Tarihi:\s*(.+)/)), prev: us(prev), total: us(total), min: us(get(/Asgari Ödeme Tutarı\s*:\s*([\d,]+\.\d{2})/) ?? '0'), rate: Number(get(/Aylık TL\s*%(\d+\.\d+)/)) || undefined });
}

/* ---------- Ziraat Bankkart ---------- */
const ZIRAAT_ROW = /^(\d{2}\.\d{2}\.\d{4})\s+(.+?)\s+(\d[\d.]*,\d{2})([+-])?(?:\s+\d[\d.]*,\d{2})?$/;
function ziraat(lines: string[]): ParsedStatement | null {
  const all = lines.join('\n'), get = (r: RegExp) => r.exec(all)?.[1];
  const cut = dmy(get(/(?<!Sonraki )Hesap Kesim Tarihi\s*:\s*(\S+)/)), total = get(/Dönem Borcu TL\s*:\s*(-?[\d.]+,\d{2})/), prev = get(/ÖNCEKİ AYDAN DEVİR\s+(-?[\d.]+,\d{2}[+-]?)/);
  if (!cut || total === undefined || prev === undefined) return null;
  const rows: Row[] = [], cards: string[] = [], skipped: string[] = []; let card = '';
  for (const l of lines) {
    if (/^Faiz ve Ücretler/.test(l)) { card = ''; continue; }
    const c = /^KART NO\s*:\s*\S*?(\d{4})\s*\//.exec(l); if (c) { card = c[1]; if (!cards.includes(card)) cards.push(card); continue; }
    if (!card) continue;
    const m = ZIRAAT_ROW.exec(l), date = m && dmy(m[1]); if (!m || !date) { if (/^\d{2}\.\d{2}\.\d{4}\s/.test(l)) skipped.push(l); continue; }
    const amount = tr(m[3]), back = m[4] === '+', inst = /\((\d[\d.]*)\s*TL İşlemin (\d{1,2})\/(\d{1,2}) Taksidi\)/i.exec(m[2]);
    const pays = back && /ödeme/i.test(m[2]);
    let title = m[2], bought: string | undefined;
    if (inst) {
      // "05/02 MAGAZA 09.Tak İSTANBUL (1200.00 TL İşlemin 9/12 Taksidi)": baştaki gün/ay alışverişin tarihidir.
      const d = /^(\d{2})\/(\d{2})\s+/.exec(title), back2 = Number(inst[2]) - 1;
      if (d) { let y = Number(date.slice(0, 4)); const mo = Number(date.slice(5, 7)) - back2; if (mo <= 0) y -= Math.ceil((1 - mo) / 12); const b = iso(y, Number(d[2]), Number(d[1])); if (validDate(b) && b <= date) bought = b; }
      title = title.replace(/^\d{2}\/\d{2}\s+/, '').replace(/\s*\(\d[\d.]* TL.*$/i, '').replace(/\s+\d{1,2}\.Tak\b/i, '');
    }
    rows.push({ date: bought ?? date, raw: m[2], title: pays ? 'Kart ödemesi' : merchant(title.replace(/\s+Sat[iı][sş] [İIi]ade$/i, ''), true), amount, kind: pays ? 'payment' : back ? 'refund' : 'expense', installment: inst ? { no: Number(inst[2]), total: Number(inst[3]) } : undefined, whole: inst ? Math.round(Number(inst[1]) * 100) : undefined, card, sure: true });
  }
  return finish({ rows, skipped, bank: 'Ziraat', cards, cutDate: cut, dueDate: dmy(get(/(?<!Sonraki )Son Ödeme Tarihi\s*:\s*(\S+)/)), prev: tr(prev.replace(/[+-]$/, '')) * (prev.endsWith('+') ? -1 : 1), total: tr(total), min: tr(get(/Asgari Ödeme Tutarı TL\s*:\s*([\d.]+,\d{2})/) ?? '0,00'), rate: Number(get(/Aylık Faiz Oranları: Alışveriş Faizi %(\d+,\d+)/)?.replace(',', '.')) || undefined });
}

/** Sonraki sayfanın başı önceki sayfanın sonunu tekrarlıyorsa tekrar atılır. */
export function joinPages(pages: string[][]): string[] {
  const out = [...(pages[0] ?? [])];
  for (const p of pages.slice(1)) {
    let cut = 0;
    for (let at = Math.max(0, out.length - p.length); at < out.length && !cut; at++) {
      const n = out.length - at, same = p.slice(0, n).filter((l, i) => l === out[at + i]).length;
      if (p[0].length > 12 && p[0] === out[at] && same >= Math.max(1, n - 1)) { cut = n; if (p[n - 1] !== out.at(-1)) out[out.length - 1] = p[n - 1]; }
    }
    out.push(...p.slice(cut));
  }
  return out;
}
/** Bilinen banka ekstresi. Satırların toplamı belgedeki borçla karşılaştırılır; sayfa tekrarı ancak toplam öyle tutuyorsa atılır. */
export function readBank(pages: string[][]): ParsedStatement | null {
  const text = pages.flat().join('\n'), read = /QNB/.test(text) && /Dönem Bakiyeniz/.test(text) ? qnb : /Bankkart Lira/.test(text) && /KART NO\s*:/.test(text) ? ziraat : null;
  if (!read) return null;
  const a = read(joinPages(pages)); if (a?.exact) return a;
  const b = read(pages.flat()); return b?.exact ? b : a ?? b;
}
