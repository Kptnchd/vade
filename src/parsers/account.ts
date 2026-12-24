import { norm } from '../domain/ledger.ts';
import { iso, validDate } from '../domain/dates.ts';
import { merchant } from './merchant.ts';
import type { ParsedStatement, Row } from './statement.ts';

const title = (s: string) => s.trim().split(/\s+/).map((w) => w.charAt(0).toLocaleUpperCase('tr') + w.slice(1).toLocaleLowerCase('tr')).join(' ');
export interface Meaning { title: string; card?: string; kind?: Row['kind']; person?: boolean; /** Kendi adına başka bankaya ya da hesaba */ own?: string; toCard?: string; category?: string }
/** Banka hesabı açıklamasının ne anlattığını bulur: alışveriş, kişiye havale, kart ödemesi, fatura, kendi hesabı. */
export function meaning(raw: string, holder = ''): Meaning {
  const s = raw.replace(/\s+/g, ' ').trim(), n = norm(s); let m: RegExpExecArray | null;
  if ((m = /POS AL[Iİı][SŞ]VER[Iİ][SŞ].*?(\d{4})\s+[Iİ][SŞ]YER[Iİ]\s*:?\s*(.+?)(?:\s*MUTABAKAT.*)?$/i.exec(s))) return { title: merchant(m[2].replace(/^S['’‘]/, 'S/').replace(/^\d{4}-\d{4}-/, '')), card: m[1] };
  if (/\bkk\b.*odeme|kredi kart\w* .*(odeme|borc)|kart borc\w* (odeme|tahsil)/.test(n)) { const no = /(\d{4})\s+(?:KK|KRED|kredi)/i.exec(s)?.[1]; return { title: 'Kart ödemesi', toCard: no ?? '' }; }
  // "X Bank A.Ş./TR00…-AD SOYAD/not FAST işlemi"
  if ((m = /^(.*?)\s*\/?\s*TR\d{10,}\s*-\s*(.+?)(?:\s*[/'’.,]\s*(.*?))?\s*(?:FAST|EFT|HAVALE)\b.*$/i.exec(s))) {
    const who = m[2].trim(), note = norm(m[3] ?? ''), bank = m[1].replace(/^[O0]NB\b/, 'QNB');
    if (holder && norm(who) === norm(holder)) return { title: `${bank.split(/\s+/).slice(0, bank.startsWith('QNB') ? 1 : 2).join(' ')} hesabıma`, own: bank };
    const cat = /\bkira/.test(note) ? 'Kira ve aidat' : /aidat/.test(note) ? 'Kira ve aidat' : /burs|kurs|okul/.test(note) ? 'Eğitim' : /bagis|zekat|fitre|sadaka|kurban/.test(note) ? 'Bağış' : 'Kişilere gönderilen';
    return { title: `${title(who)}${/\bkira/.test(note) ? ' (kira)' : /aidat/.test(note) ? ' (aidat)' : ''}`, person: true, category: cat };
  }
  if ((m = /^G[öo]nd(?:eren)?\s*:?\s*(.+?)\s+[\d][\dA-Z]{2,4}-/i.exec(s))) { const who = m[1].trim(); return holder && norm(who) === norm(holder) ? { title: 'Kendi hesabımdan gelen', own: 'gelen' } : { title: title(who), person: true }; }
  if (/\d+ nolu hesap(tan|a|ima)\b/.test(n) || /\bvirman\b/.test(n)) return { title: /hesaba|hesabima/.test(n) ? 'Kendi hesabıma' : 'Kendi hesabımdan gelen', own: 'hesap' };
  if (/mesaj ucreti/.test(n)) return { title: 'Mesaj ücreti', category: 'Faiz ve kart masrafı' };
  if (/\bhgs\b/.test(n)) return { title: 'HGS', category: 'Ulaşım' }; if (/\bogs\b/.test(n)) return { title: 'OGS', category: 'Ulaşım' };
  if (/iptal islem.*iade/.test(n)) return { title: 'İptal edilen alışveriş', kind: 'refund', card: /^(\d{4})?.*?(\d{4})\s/.exec(s)?.[2] };
  for (const [r, t] of [[/\bigdas\b/, 'İGDAŞ'], [/\bturksat\b/, 'Türksat'], [/\bvodafone\b/, 'Vodafone'], [/\bturkcell\b/, 'Turkcell'], [/turk telekom/, 'Türk Telekom'], [/enerjisa/, 'Enerjisa'], [/\biski\b/, 'İSKİ'], [/ck (bogazici|akdeniz)/, 'CK Enerji'], [/superonline/, 'Superonline'], [/turknet/, 'TurkNet']] as const) if (r.test(n)) return { title: t, category: 'Faturalar' };
  if ((m = /^(.*?)\s*(?:Ziraat Mobil|Mobil|[İI]nternet)?\s*(?:Havale|EFT|FAST)(?: [iİ][sş]lemi)?$/i.exec(s)) && m[1]) return { title: m[1].slice(0, 80), person: true };
  return { title: merchant(s.replace(/\s*(?:[-/,]\s*)?(?:abone|tesisat|s[öo]zle[şs]me|fatura|fat)\s*(?:no)?\b.*$/i, '')) };
}
/** Genel okuyucunun çıkardığı hesap satırlarını anlamlandırır; bakiyeler zincir gibi tutuyorsa belge doğrulanmış sayılır. */
export function readAccount(p: ParsedStatement, lines: string[]): ParsedStatement {
  const all = lines.join('\n').slice(0, 20000), bank = /ziraat/i.test(all) ? 'Ziraat' : /\bqnb\b/i.test(all) ? 'QNB' : /garanti/i.test(all.slice(0, 600)) ? 'Garanti' : undefined;
  const head = lines.slice(0, 30).join('\n'), holder = /Say[ıi]n\s*:?\s*(.+?)(?:\s{2,}|\s+[ŞS]ube|\t|$)/m.exec(head)?.[1]?.trim(), no = /Hesap No\s*:?\s*\d+\s*-\s*(\d{4})(?!\d)/i.exec(head)?.[1] ?? /Hesap No\s*:?\s*\S*?(\d{4})\s*$/im.exec(head)?.[1];
  const span = /D[öo]nem\s*:?\s*(\d{2})[.\s]+(\d{2})[.\s]+(\d{4})\s*-\s*(\d{2})[.\s]+(\d{2})[.\s]+(\d{4})/i.exec(head), d = (i: number) => { const x = span ? iso(Number(span[i + 2]), Number(span[i + 1]), Number(span[i])) : ''; return validDate(x) ? x : undefined; };
  const rows = p.rows.map((r): Row => { const m = meaning(r.raw ?? r.title, holder); return { ...r, title: m.title, card: m.card, person: m.person, own: m.own, toCard: m.toCard, hint: m.category, kind: m.toCard !== undefined && r.kind === 'expense' ? 'payment' : m.kind && r.kind !== 'expense' ? m.kind : r.kind }; });
  const withBal = p.rows.every((r) => r.balance !== undefined) && rows.length > 0, out: ParsedStatement = { ...p, rows, bank, holder, cards: no ? [no] : [] };
  if (withBal && p.chainOk) {
    const inc = (r: Row) => (p.rows[rows.indexOf(r)].kind === 'expense' ? -r.amount : r.amount), newestFirst = rows.length > 1 ? rows[0].balance! - rows[1].balance! === inc(rows[0]) : true;
    const first = newestFirst ? rows.at(-1)! : rows[0], last = newestFirst ? rows[0] : rows.at(-1)!;
    Object.assign(out, { opening: first.balance! - inc(first), closing: last.balance, from: d(1) ?? first.date, to: d(4) && d(4)! >= last.date ? d(4) : last.date, exact: true, diff: 0 });
    for (const r of rows) r.ref = `${bank ?? 'hesap'}|${no ?? ''}|${r.date}|${inc(r)}|${r.balance}`;
  }
  return out;
}
