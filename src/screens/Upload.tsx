import { useState } from 'react';
import type { State, Tx } from '../domain/types.ts';
import { CATEGORIES } from '../domain/types.ts';
import { applyPayslip, applyPlan, pickAccount, planImport, toRecord, type PlanRow } from '../domain/importer.ts';
import { cutFor, norm, openingCut, statements } from '../domain/ledger.ts';
import { guessCategory } from '../domain/insights.ts';
import { dateLabel, monthLabel, monthOf } from '../domain/dates.ts';
import { parsePayslip, type Payslip, type TextItem } from '../parsers/payslip.ts';
import { readHtmlTable, readXlsx } from '../parsers/xlsx.ts';
import { cellLines, csvLines, MAX_LINES, parseStatement, toLines } from '../parsers/statement.ts';
import { readPdf } from '../parsers/pdf.ts';
import { parseReceipts, type Receipt } from '../parsers/receipt.ts';
import { update } from '../store.ts';
import { Field, Modal, Money, Select, tl } from '../ui.tsx';

type Doc = { name: string; lines: string[] };
function decode(b: ArrayBuffer): string { const h = new Uint8Array(b.slice(0, 2)); if (h[0] === 0xff && h[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); if (h[0] === 0xfe && h[1] === 0xff) return new TextDecoder('utf-16be').decode(b); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1254').decode(b); } }
export function Upload({ s, onClose, manual, goIncome, receipts, today, paste, setPaste }: { s: State; today: string; onClose: () => void; manual: () => void; goIncome: () => void; receipts: (r: Receipt[]) => void; paste: string; setPaste: (t: string) => void }) {
  const [busy, setBusy] = useState(''), [over, setOver] = useState(false), [msgs, setMsgs] = useState<string[]>([]);
  const [bad, setBad] = useState<Payslip[]>([]), [slips, setSlips] = useState(0), [docs, setDocs] = useState<Doc[]>([]);
  const [locked, setLocked] = useState<{ file: File; wrong: boolean }[]>([]), [pw, setPw] = useState('');
  const [perr, setPerr] = useState('');
  const takeText = (t: string) => { try { const r = parseReceipts(t, today); if (!s.accounts.length) return setPerr('Önce Hesaplar sayfasından bir hesap ekle.'); receipts(r); } catch (e: any) { setPerr(e?.message ?? 'Okunamadı'); } };
  const say = (m: string) => setMsgs((x) => [...x, m]);
  const addDoc = (name: string, lines: string[]) => (lines.length > MAX_LINES ? say(`${name}: çok uzun (${lines.length} satır). Bankadan daha kısa bir dönem indir.`) : setDocs((d) => [...d, { name, lines }]));
  async function read(f: File, password?: string) {
    if (/^image\//.test(f.type) || /\.(jpe?g|png|heic|webp)$/i.test(f.name)) return say(`${f.name}: fotoğrafı Claude sohbetine gönder, verdiği fiş verisini aşağıdaki kutuya yapıştır.`);
    if (f.size > (/\.(pdf|xlsx)$/i.test(f.name) ? 25e6 : 5e6)) return say(`${f.name}: dosya çok büyük.`);
    if (/\.json$/i.test(f.name)) return takeText(await f.text());
    if (/\.xlsx?$/i.test(f.name)) { try { const b = await f.arrayBuffer(), h = new Uint8Array(b.slice(0, 4)); if (h[0] === 0xd0 && h[1] === 0xcf) return say(`${f.name}: eski Excel biçimi (.xls) okunamıyor. Bankadan .xlsx, CSV ya da PDF indir.`); const rows = h[0] === 0x50 && h[1] === 0x4b ? await readXlsx(b) : readHtmlTable(decode(b)); addDoc(f.name, cellLines(rows)); } catch { say(`${f.name}: Excel dosyası açılamadı. PDF ya da CSV ile dene.`); } return; }
    if (/\.(csv|txt)$/i.test(f.name) || f.type === 'text/csv') { const text = decode(await f.arrayBuffer()); if (/"fisler"/.test(text)) return takeText(text); addDoc(f.name, csvLines(text)); return; }
    let pages: TextItem[][];
    try { pages = await readPdf(await f.arrayBuffer(), password); } catch (e: any) { if (e?.name === 'PasswordException') setLocked((l) => [...l, { file: f, wrong: !!password }]); else say(`${f.name}: dosya açılamadı. PDF, Excel ya da CSV olduğundan emin ol.`); return; }
    const all = pages.flat(), text = all.map((i) => i.str).join(' ');
    if (text.trim().length < 40) return say(`${f.name}: içinde metin yok, taranmış görüntü olabilir. Bankanın verdiği orijinal PDF’i yükle.`);
    if (/Net Ödenen/.test(text) && /Bordro/.test(text)) { try { const p = parsePayslip(pages[0]); if (p.verified) { update((x) => applyPayslip(x, toRecord(p))); setSlips((n) => n + 1); say(`${monthLabel(p.period)} bordrosu eklendi. Yatan ${tl(p.netPaid)}.`); } else setBad((b) => [...b, p]); } catch (e: any) { say(`${f.name}: bordro okunamadı. ${e?.message ?? ''}`); } return; }
    addDoc(f.name, pages.flatMap(toLines));
  }
  async function take(list: FileList | File[]) { setMsgs([]); for (const f of [...list]) { setBusy(f.name); await read(f); } setBusy(''); }
  if (docs.length) return <Review key={docs[0].name + docs.length} s={s} doc={docs[0]} left={docs.length - 1} onDone={(m) => { say(m); setDocs((d) => d.slice(1)); }} onClose={onClose} />;
  return <Modal keep title="Belge yükle" onClose={onClose}><div className="form">
    <div className={`drop${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}><h3>Bordro veya ekstre</h3><p className="muted">PDF, Excel ya da CSV. Birden fazla dosya seçebilirsin. Dosyalar cihazından çıkmaz.</p><label className="btn pri file">Dosya seç<input type="file" multiple accept=".pdf,.csv,.txt,.xlsx,.xls,.json,image/*" onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; take(l); }} /></label></div>
    {busy && <p role="status">{busy} okunuyor…</p>}<div role="status">{msgs.map((m, i) => <p key={i} style={{ padding: '6px 0', fontSize: 15 }}>{m}</p>)}</div>
    {locked[0] && <form onSubmit={async (e) => { e.preventDefault(); const [l] = locked; setLocked((x) => x.slice(1)); setBusy(l.file.name); await read(l.file, pw); setPw(''); setBusy(''); }}><Field label={`${locked[0].file.name} şifresi`} hint={locked[0].wrong ? 'Şifre yanlış, yeniden dene. Şifre saklanmaz.' : 'Şifre yalnızca bu dosyayı açmak için kullanılır, saklanmaz.'}>{(id) => <input id={id} type="password" autoComplete="off" required value={pw} onChange={(e) => setPw(e.target.value)} />}</Field><div className="btns"><button className="btn pri">Aç</button><button type="button" className="btn" onClick={() => setLocked((x) => x.slice(1))}>Atla</button></div></form>}
    {bad[0] && <div className="note w"><span><b>{monthLabel(bad[0].period)} bordrosunda toplamlar tutmuyor.</b> Yatan {tl(bad[0].netPaid)}. {bad[0].checks.filter((c) => !c.ok).map((c) => `${c.label}: fark ${tl(Math.abs(c.diff))}.`).join(' ')}</span><span className="btns"><button className="btn" onClick={() => { const p = bad[0]; update((x) => applyPayslip(x, toRecord(p))); setSlips((n) => n + 1); setBad((b) => b.slice(1)); }}>Yine de ekle</button><button className="btn" onClick={() => setBad((b) => b.slice(1))}>Ekleme</button></span></div>}
    <form onSubmit={(e) => { e.preventDefault(); takeText(paste); }}><Field label="Fiş verisi" hint="Fiş fotoğrafını Claude sohbetine gönder, verdiği kod kutusunu kopyalayıp buraya yapıştır.">{(id) => <textarea id={id} value={paste} style={{ minHeight: 88 }} autoComplete="off" autoCorrect="off" spellCheck={false} aria-invalid={!!perr} onChange={(e) => { setPaste(e.target.value); setPerr(''); }} />}</Field>{perr && <p className="err" role="alert">{perr}</p>}<button className="btn pri" disabled={!paste.trim()}>Fişi aç</button></form>
    {slips > 0 && !busy && <button className="btn pri" onClick={goIncome}>Geliri gör</button>}
    {!slips && <button className="ghost" onClick={manual}>Belge yok, elle ekle</button>}
  </div></Modal>;
}
function Review({ s, doc, left, onDone, onClose }: { s: State; doc: Doc; left: number; onDone: (m: string) => void; onClose: () => void }) {
  const make = (id: string) => { const a = s.accounts.find((x) => x.id === id); if (!a) return null; const p = parseStatement(doc.lines, a.type); return { a, p, rows: planImport(s, a, p) }; };
  const [first] = useState(() => make(pickAccount(doc.name.replace(/\.\w+$/, ''), s.accounts) ?? pickAccount(doc.lines.slice(0, Math.max(0, doc.lines.findIndex((l) => /^\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/.test(l))) || 0).slice(0, 15).join(' '), s.accounts) ?? (s.accounts.length === 1 ? s.accounts[0].id : '')));
  const [plan, setPlan] = useState(first), [rows, setRows] = useState<PlanRow[]>(first?.rows ?? []), [ok, setOk] = useState(false), [total, setTotal] = useState<number | null>(first?.p.total ?? null), [only, setOnly] = useState(false);
  const pick = (id: string) => { const m = make(id); setPlan(m); setRows(m?.rows ?? []); setTotal(m?.p.total ?? null); setOk(false); setOnly(false); };
  const a = plan?.a, acc = a?.id ?? '', p = plan?.p, on = rows.filter((r) => r.include), patches = rows.filter((r) => !r.include && r.patch).length, sum = (k: string[]) => on.filter((r) => k.includes(r.tx.kind)).reduce((n, r) => n + r.row.amount, 0);
  const change = (i: number, x: Partial<PlanRow>) => { setRows(rows.map((r, j) => (j === i ? { ...r, ...x } : r))); setOk(false); };
  const setType = (i: number, v: string) => { const o = plan!.rows[i].tx, base = { id: o.id, date: rows[i].row.date, title: o.title, source: o.source, accountId: acc, amount: rows[i].row.amount };
    const tx: Tx = v === '@income' ? { ...base, kind: 'income' } : v === '@refund' ? { ...base, kind: 'refund', category: 'Diğer', context: 'Kişisel' } : v === '@pay' ? { ...base, kind: 'transfer', accountId: s.settings.mainAccountId ?? '', toAccountId: acc } : v.startsWith('>') ? { ...base, kind: 'transfer', toAccountId: v.slice(1) } : { ...(o.kind === 'expense' ? o : { ...base, context: 'Kişisel' as const }), kind: 'expense', category: v };
    change(i, { tx, include: rows[i].include || (rows[i].tx.kind === 'transfer' && !rows[i].tx.toAccountId && !!v) }); };
  const val = (r: PlanRow) => (r.tx.kind === 'income' ? '@income' : r.tx.kind === 'refund' ? '@refund' : r.tx.kind === 'transfer' ? (r.tx.toAccountId === acc ? '@pay' : r.tx.toAccountId ? `>${r.tx.toAccountId}` : '') : r.tx.category!);
  const opts: [string, string][] = [...CATEGORIES.map((c): [string, string] => [c, c]), ['@refund', 'İade'], ...(a?.type === 'credit' ? (s.settings.mainAccountId ? [['@pay', 'Kart ödemesi'] as [string, string]] : []) : [['@income', 'Gelir'] as [string, string], ...s.accounts.filter((x) => x.id !== acc).map((x): [string, string] => [`>${x.id}`, `${x.type === 'credit' ? 'Kart ödemesi' : 'Aktarım'}: ${x.name}`])])];
  // Ekstre borcu ile Vade'nin aynı dönem için hesapladığı borç karşılaştırılır.
  const cut = a?.type === 'credit' && rows.length ? cutFor(a, p?.cutDate ?? rows.reduce((m, r) => (r.row.date > m ? r.row.date : m), '')) : '', mine = cut ? statements(applyPlan(s, rows), a!, cut).filter((x) => x.cut <= cut).reduce((n, x) => n + (monthOf(x.cut) === monthOf(cut) ? x.amount : 0), 0) : 0, covered = !!cut && !!a && cut <= a.startDate, gap = total === null ? null : total - mine;
  const canFix = gap !== null && Math.abs(gap) > 1 && !!a && !covered && cut === openingCut(a), [fix, setFix] = useState(false);
  const warn = rows.filter((r) => r.note && !r.note.startsWith('Zaten')).length, shown = rows.map((r, i) => ({ r, i })).filter(({ r }) => !only || (r.note && !r.note.startsWith('Zaten')));
  return <Modal title="Ekstreyi kontrol et" wide ask={rows.length > 0} askText="Bu ekstre kaydedilmedi." onClose={onClose}><div className="form"><p>{doc.name}{left ? `, sırada ${left} dosya daha var` : ''}</p>
    {s.accounts.length ? <Field label="Bu belge hangi hesabın?" hint={a && a.id === first?.a.id && s.accounts.length > 1 ? 'Dosyanın adından ya da başlığından tahmin ettim, doğru mu?' : undefined}>{(id) => <Select id={id} value={acc} onChange={pick} options={[['', 'Seç'], ...s.accounts.map((x): [string, string] => [x.id, x.name])]} />}</Field> : <p>Önce Hesaplar sayfasından bu ekstrenin hesabını ekle.</p>}
    {acc && !rows.length && <p>Bu dosyada tarih ve tutar içeren satır bulamadım. Bu bankanın biçimi için okuyucunun ayarlanması gerekiyor.</p>}
    {rows.length > 0 && <><div className="note"><span>{rows.length} satır bulundu, {rows.filter((r) => r.note?.startsWith('Zaten')).length} tanesi zaten kayıtlı.{a?.type !== 'credit' ? (p!.chainOk ? ' Tutarlar bakiye sütunuyla doğrulandı.' : ' Bakiye sütunuyla doğrulanamadı, türleri kontrol et.') : ''}</span>{warn > 0 && <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />Yalnızca dikkat isteyen {warn} satır</label>}</div>
      <div>{shown.map(({ r, i }) => <div key={r.tx.id} className={`imp${r.include ? '' : ' off'}`}><input type="checkbox" aria-label={`${r.tx.title} kaydedilsin`} checked={r.include} disabled={r.tx.kind === 'transfer' && (!r.tx.accountId || !r.tx.toAccountId)} onChange={(e) => change(i, { include: e.target.checked })} /><span className="dt">{r.row.date.split('-').reverse().join('.')}</span><span className="t">{r.tx.title}{r.row.installment ? ` (${r.row.installment.no}/${r.row.installment.total} taksit)` : ''}{r.note && <small>{r.note}</small>}</span><span className="s"><Select label={`${r.tx.title} türü`} value={val(r)} onChange={(v) => setType(i, v)} options={val(r) ? opts : [['', 'Hangi kart?'], ...opts]} /></span><b>{r.tx.kind === 'income' || r.tx.kind === 'refund' ? '+' : ''}{tl(r.row.amount)}</b></div>)}</div>
      {p!.skipped.length > 0 && <details className="note w" style={{ display: 'block' }}><summary>{p!.skipped.length} satır okunamadı, elle ekle</summary>{p!.skipped.slice(0, 40).map((l, i) => <p key={i} style={{ fontSize: 14, padding: '4px 0', overflowWrap: 'anywhere' }}>{l}</p>)}</details>}
      <div className="two"><span>Seçili harcama<b>{tl(sum(['expense']))}</b></span><span>{a?.type === 'credit' ? 'İade' : 'Gelir ve iade'}<b>{tl(sum(['income', 'refund']))}</b></span><span>Kart ödemesi, aktarım<b>{tl(sum(['transfer']))}</b></span></div>
      {cut && !covered && <div className="g2"><Field label="Ekstredeki dönem borcu" hint={p!.total !== undefined ? 'Belgeden okundu' : 'Yazarsan karşılaştırırım'}>{(id) => <Money id={id} value={total} onChange={(v) => { setTotal(v); setOk(false); }} />}</Field><div className="two"><span>Vade’nin hesabı<b>{tl(mine)}</b>{gap === null ? `${dateLabel(cut)} kesimi` : Math.abs(gap) <= 1 ? 'Tutuyor' : `Fark ${tl(Math.abs(gap))}`}</span></div></div>}
      {gap !== null && !covered && cut && Math.abs(gap) > 1 && <p className="err">{gap > 0 ? 'Ekstre daha yüksek: önceki dönemden kalan borç, faiz ya da okunamayan bir satır olabilir.' : 'Vade daha yüksek: iki kez girilmiş ya da başka döneme ait bir satır olabilir.'}</p>}
      {canFix && <label className="check"><input type="checkbox" checked={fix} onChange={(e) => setFix(e.target.checked)} />Farkı kartın açılış borcuna yansıt (kartı eklerken bu dönemde birikmiş borcu yazmadıysan)</label>}
      <label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />Satırları ve toplamı belgeyle karşılaştırdım</label></>}
    <div className="foot"><button className="btn sp" onClick={() => onDone(`${doc.name} atlandı.`)}>Bu dosyayı atla</button><button className="btn pri" disabled={!ok || !(on.length + patches)} onClick={() => { const m = [on.length ? `${on.length} işlem eklendi` : '', patches ? `${patches} kayıt güncellendi` : ''].filter(Boolean).join(', '); update((x) => { const rules = { ...x.rules }; for (const r of on) if (r.tx.category && r.tx.kind === 'expense' && !r.tx.fixed && guessCategory(x, r.tx.title) !== r.tx.category) rules[norm(r.tx.title)] = r.tx.category; const y = applyPlan(x, rows); return { ...y, rules, accounts: canFix && fix ? y.accounts.map((z) => (z.id === acc ? { ...z, openingPeriod: (z.openingPeriod ?? 0) + gap! } : z)) : y.accounts }; }, m); onDone(`${doc.name}: ${m}.`); }}>{on.length ? `${on.length} işlemi kaydet` : patches ? `${patches} kaydı güncelle` : 'Kaydedilecek satır yok'}</button></div>
  </div></Modal>;
}
