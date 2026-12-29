import { useState } from 'react';
import type { Account, Fixed, State } from '../domain/types.ts';
import { CATEGORIES, CONTEXTS, emptyState } from '../domain/types.ts';
import * as L from '../domain/ledger.ts';
import { dateLabel, monthLabel, monthOf, addMonths, todayIso } from '../domain/dates.ts';
import { relink, removeAccount, uid } from '../domain/importer.ts';
import { saveFile } from '../files.ts';
import { mergeStates, salvage } from '../domain/validate.ts';
import { previous, purge, replaceAll, update } from '../store.ts';
import { RecurringHints } from './Extras.tsx';
import { Savings } from './Savings.tsx';
import { savingsTotal } from '../domain/savings.ts';
import { Card, Confirm, DateField, Empty, Field, Modal, Money, Row, Select, tl, tl0 } from '../ui.tsx';

export function AccountsHero({ s, today }: { s: State; today: string }) {
  const sum = (t: string) => s.accounts.filter((a) => a.type === t).reduce((n, a) => n + L.balance(s, a, today), 0);
  const debt = s.accounts.filter((a) => a.type === 'credit').flatMap((a) => L.statements(s, a, today)).reduce((n, x) => n + x.remaining, 0);
  return <div className="hero wrap"><div><h1>Banka hesaplarında</h1><div className="big">{tl0(sum('bank'))}</div></div><div className="stat">Toplam kart borcu<b>{tl0(debt)}</b></div><div className="stat">Yemek ve ön ödemeli kart<b>{tl0(sum('prepaid'))}</b></div>{!!s.holdings?.length && <div className="stat">Birikim<b>{tl0(savingsTotal(s).total)}</b></div>}</div>;
}
const TYPES: [string, string][] = [['bank', 'Banka hesabı'], ['credit', 'Kredi kartı'], ['prepaid', 'Yemek kartı veya ön ödemeli']];
export function AccountForm({ s, a, today, onClose }: { s: State; a?: Account; today: string; onClose: () => void }) {
  const [v, set] = useState<Account>(a ?? { id: uid(), name: '', type: 'bank', startDate: today, opening: 0, cutDay: 1, dueDay: 11, openingStatement: 0, openingPeriod: 0 });
  const cur = a && a.type !== 'credit' ? L.balance(s, a, today) : 0, [bal, setBal] = useState<number | null>(a ? cur : null), [st, setSt] = useState<number | null>(a?.openingStatement ?? null), [pe, setPe] = useState<number | null>(a?.openingPeriod ?? null), [err, setErr] = useState('');
  const up = (p: Partial<Account>) => set({ ...v, ...p }), credit = v.type === 'credit';
  const days = Array.from({ length: 31 }, (_, i) => String(i + 1));
  const used = s.txs.filter((t) => t.accountId === v.id && t.kind !== 'transfer').length;
  return <Modal title={a ? 'Hesabı düzenle' : 'Hesap ekle'} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!v.name.trim()) return;
    if (e.currentTarget.querySelector('[aria-invalid=true]')) return setErr('Okunamayan tutarı düzelt.');
    if (!credit && bal === null) return setErr('Bakiyeni yaz. Sıfırsa 0 yaz.');
    // Düzenlemede bugünkü bakiye yazılır; fark açılışa yansıtılır, geçmiş bozulmaz.
    const fact = a && L.lastFact(a), facts = fact && !credit && bal !== cur ? a.facts!.map((f) => (f === fact ? { ...f, total: f.total + (bal! - cur) } : f)) : v.facts;
    const acc = { ...v, facts, name: v.name.trim(), opening: credit ? 0 : a ? a.opening + (fact ? 0 : bal! - cur) : bal!, openingStatement: credit ? st ?? 0 : undefined, openingPeriod: credit ? pe ?? 0 : undefined };
    update((x) => { const settings = { ...x.settings }; if (!settings.mainAccountId && acc.type === 'bank') settings.mainAccountId = acc.id; const y = { ...x, settings, accounts: a ? x.accounts.map((z) => (z.id === a.id ? acc : z)) : [...x.accounts, acc] }; return a ? y : relink(y); }, a ? 'Hesap güncellendi' : 'Hesap eklendi'); onClose(); }}>
    <Field label="Ad">{(id) => <input id={id} required maxLength={60} value={v.name} placeholder="Örneğin Ziraat kredi" onChange={(e) => up({ name: e.target.value })} />}</Field>
    {!a && <Field label="Tür">{(id) => <Select id={id} value={v.type} onChange={(t) => up({ type: t as Account['type'] })} options={TYPES} />}</Field>}
    {credit ? <><div className="g2"><Field label="Hesap kesim günü">{(id) => <Select id={id} value={String(v.cutDay)} onChange={(x) => up({ cutDay: Number(x) })} options={days} />}</Field><Field label="Son ödeme günü">{(id) => <Select id={id} value={String(v.dueDay)} onChange={(x) => up({ dueDay: Number(x) })} options={days} />}</Field></div>
      {a?.facts?.length ? <p className="muted">Borcun {dateLabel(L.lastFact(a)!.cut)} ekstresinden hesaplanıyor.</p> : <div className="g2"><Field label="Kesilmiş ekstre borcu" hint={a ? `${dateLabel(a.startDate)} günündeki tutar` : 'Ödediysen boş bırak'}>{(id) => <Money id={id} value={st} onChange={setSt} />}</Field><Field label="Yeni dönem harcaması" hint={a ? `${dateLabel(a.startDate)} günündeki tutar` : 'Henüz ekstreye girmemiş'}>{(id) => <Money id={id} value={pe} onChange={setPe} />}</Field></div>}</>
      : <Field label="Bugünkü bakiye" hint={a ? 'Bankadakiyle tutmuyorsa gerçek bakiyeyi yaz.' : undefined}>{(id) => <Money id={id} value={bal} onChange={setBal} />}</Field>}
    {!a && <Field label="Bu tutarların tarihi" hint="Daha eski işlemleri sonradan yüklersen bakiyeye ikinci kez eklenmez. O gün yapıp bu tutara dahil ettiklerini ayrıca girme.">{(id) => <DateField id={id} max={today} value={v.startDate} onChange={(d) => up({ startDate: d })} />}</Field>}
    {err && <p className="err" role="alert">{err}</p>}
    <div className="foot">{a && <Confirm className="btn bad sp" label="Sil" sure={used ? `Hesabı ve ${used} işlemini sil` : 'Evet, sil'} onYes={() => { replaceAll((x) => removeAccount(x, a.id), `${a.name} silindi`); onClose(); }} />}<button className="btn pri">Kaydet</button></div>
  </form></Modal>;
}
export function FixedForm({ s, f, today, onClose }: { s: State; f?: Fixed; today: string; onClose: () => void }) {
  const [v, set] = useState<Fixed>(f ?? { id: uid(), name: '', amount: 0, day: 1, accountId: s.settings.mainAccountId ?? s.accounts[0]?.id ?? '', category: 'Faturalar', context: 'Ev', startDate: today });
  const up = (p: Partial<Fixed>) => set({ ...v, ...p });
  return <Modal title={f ? 'Sabit ödemeyi düzenle' : 'Sabit ödeme ekle'} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!v.name.trim() || v.amount <= 0) return; update((x) => ({ ...x, fixed: f ? x.fixed.map((y) => (y.id === f.id ? v : y)) : [...x.fixed, v] }), f ? 'Sabit ödeme güncellendi' : 'Sabit ödeme eklendi'); onClose(); }}>
    <Field label="Ad">{(id) => <input id={id} required maxLength={60} value={v.name} placeholder="Örneğin kira" onChange={(e) => up({ name: e.target.value })} />}</Field>
    <div className="g2"><Field label="Aylık tutar">{(id) => <Money id={id} required value={v.amount || null} onChange={(x) => up({ amount: x ?? 0 })} />}</Field><Field label="Ayın günü">{(id) => <Select id={id} value={String(v.day)} onChange={(x) => up({ day: Number(x) })} options={Array.from({ length: 31 }, (_, i) => String(i + 1))} />}</Field></div>
    <Field label="Nereden ödeniyor">{(id) => <Select id={id} value={v.accountId} onChange={(x) => up({ accountId: x })} options={s.accounts.map((a): [string, string] => [a.id, a.name])} />}</Field>
    <div className="g2"><Field label="Kategori">{(id) => <Select id={id} value={v.category} onChange={(x) => up({ category: x })} options={CATEGORIES} />}</Field><Field label="Kimin için">{(id) => <Select id={id} value={v.context} onChange={(x) => up({ context: x as Fixed['context'] })} options={CONTEXTS} />}</Field></div>
    <div className="foot">{f && <button type="button" className="btn bad sp" onClick={() => { update((x) => ({ ...x, fixed: x.fixed.filter((y) => y.id !== f.id) }), `${f.name} silindi`); onClose(); }}>Sil</button>}<button className="btn pri">Kaydet</button></div>
  </form></Modal>;
}
function Backup({ s }: { s: State }) {
  const [msg, setMsg] = useState(''), [text, setText] = useState('');
  const day = new Date().toLocaleDateString('sv');
  const save = async (name: string, data: string, type: string) => { setMsg(''); setText(''); const r = await saveFile(name, data, type); if (r === 'copy') { setText(data); setMsg('Dosya indirilemedi. Aşağıdaki metni kopyalayıp sakla.'); } else if (r === 'saved') setMsg('Dosya kaydedildi.'); return r; };
  const csv = () => { const q = (x: unknown) => { let v = String(x ?? ''); if (/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/.test(v)) v = `'${v}`; return `"${v.replace(/"/g, '""')}"`; }; const nm = (id?: string) => s.accounts.find((a) => a.id === id)?.name ?? ''; const kinds = { expense: 'Harcama', refund: 'İade', income: 'Gelir', transfer: 'Aktarım' };
    return '\uFEFF' + [['Tarih', 'Tür', 'Açıklama', 'Hesap', 'Karşı hesap', 'Kategori', 'Kimin için', 'Taksit', 'Tutar', 'Araç', 'Araç masrafı', 'Kilometre', 'Litre'].map(q).join(';'), ...[...s.txs].sort((a, b) => a.date.localeCompare(b.date)).map((t) => [q(t.date), q(kinds[t.kind]), q(t.title), q(nm(t.accountId)), q(nm(t.toAccountId)), q(t.category), q(t.context), q(t.installments), `"${(t.amount / 100).toFixed(2).replace('.', ',')}"`, q(s.cars?.find((c) => c.id === t.car?.id)?.name), q(t.car?.kind), q(t.car?.km), q(t.car?.litres?.toString().replace('.', ','))].join(';'))].join('\r\n'); };
  const [file, setFile] = useState<State | null>(null), prev = previous(), today = todayIso();
  const count = (x: State) => { const d = x.txs.map((t) => t.date).sort(); return `${x.accounts.length} hesap, ${x.txs.length} işlem, ${x.payslips.length} bordro${d.length ? ` (${dateLabel(d[0])} ${d[0].slice(0, 4)} – ${dateLabel(d.at(-1)!)} ${d.at(-1)!.slice(0, 4)})` : ''}`; };
  const restore = async (f?: File) => { if (!f) return; setMsg(''); try { if (f.size > 25e6) throw 0; const p = salvage(JSON.parse(await f.text())); if (!p) throw 0; setFile(p.state); if (p.dropped) setMsg(`Yedekteki ${p.dropped} bozuk kayıt atlandı.`); } catch { setFile(null); setMsg('Bu dosya sağlam bir Vade yedeği değil. Kayıtlarına dokunulmadı.'); } };
  const back = async () => { const r = await save(`vade-yedek-${day}.json`, JSON.stringify(s), 'application/json'); if (r !== 'cancel') update((x) => ({ ...x, settings: { ...x.settings, lastBackup: today } })); };
  const empty = !s.txs.length && !s.accounts.length;
  return <Card title="Yedek ve ayarlar" sub={s.settings.lastBackup ? `Son yedek ${dateLabel(s.settings.lastBackup)}. Kayıtların yalnızca bu tarayıcıda duruyor.` : 'Kayıtların yalnızca bu cihazda, bu tarayıcıda duruyor'}><div className="form">
    <div className="btns"><button className="btn pri" onClick={back}>Yedek al</button><label className="btn file">Yedekten yükle<input type="file" accept=".json,application/json" onChange={(e) => { restore(e.target.files?.[0]); e.target.value = ''; }} /></label><button className="btn" onClick={() => save(`vade-islemler-${day}.csv`, csv(), 'text/csv')}>İşlemleri CSV indir</button></div>
    {file && <div className="note"><span><b>Yedekte:</b> {count(file)}<br /><b>Bu cihazda:</b> {count(s)}</span><span className="btns">{!empty && <button className="btn pri" onClick={() => { replaceAll((x) => mergeStates(x, file), 'Yedek birleştirildi'); setFile(null); }}>Birleştir</button>}<button className="btn" onClick={() => { replaceAll(() => file, 'Yedek yüklendi'); setFile(null); }}>{empty ? 'Yükle' : 'Yalnızca yedeği kullan'}</button><button className="btn" onClick={() => setFile(null)}>Vazgeç</button></span></div>}
    {msg && <p role="status">{msg}</p>}{text && <textarea readOnly aria-label="Yedek metni" value={text} onFocus={(e) => e.target.select()} />}
    <Field label="Maaşın yattığı ve kartların ödendiği hesap">{(id) => <Select id={id} value={s.settings.mainAccountId ?? ''} onChange={(v) => update((x) => relink({ ...x, settings: { ...x.settings, mainAccountId: v || undefined } }))} options={[['', 'Seçilmedi'], ...s.accounts.filter((a) => a.type === 'bank').map((a): [string, string] => [a.id, a.name])]} />}</Field>
    <Field label="Bordrodaki yemek yardımının yüklendiği kart">{(id) => <Select id={id} value={s.settings.mealAccountId ?? ''} onChange={(v) => update((x) => relink({ ...x, settings: { ...x.settings, mealAccountId: v } }))} options={[['', 'Seçilmedi'], ...s.accounts.filter((a) => a.type === 'prepaid').map((a): [string, string] => [a.id, a.name])]} />}</Field>
    <Field label="Görünüm">{(id) => <Select id={id} value={s.settings.theme ?? ''} onChange={(v) => update((x) => ({ ...x, settings: { ...x.settings, theme: (v || undefined) as State['settings']['theme'] } }))} options={[['', 'Cihazla aynı'], ['light', 'Açık'], ['dark', 'Koyu']]} />}</Field>
    {prev && prev.txs.length + prev.accounts.length > 0 && <details><summary>Son büyük değişiklikten önceki kayıtlar</summary><p className="muted" style={{ margin: '6px 0 10px' }}>{count(prev)}</p><Confirm className="btn" label="Bu hâle dön" sure="Evet, bu hâle dön" onYes={() => replaceAll(() => prev, 'Önceki kayıtlara dönüldü')} /> <Confirm label="Bu kopyayı kalıcı sil" sure="Evet, geri dönüşü yok" onYes={purge} /></details>}
    {!empty && <Confirm label="Bütün kayıtları sil" sure={`${s.accounts.length} hesap ve ${s.txs.length} işlemi sil`} onYes={() => replaceAll(() => ({ ...emptyState(), settings: { theme: s.settings.theme } }), 'Bütün kayıtlar silindi')} />}
  </div></Card>;
}
/** Yüklenen ekstrelerin ay ay dökümü; aradaki eksikler görünür. */
function Facts({ a }: { a: Account }) {
  const f = L.factsOf(a); if (!f.length) return null;
  const g = L.gaps(a), miss = g.flatMap((x) => x.months), all = [...f.map((x) => ({ m: monthOf(x.cut), v: x.total as number | null })), ...miss.map((m) => ({ m, v: null }))].sort((x, y) => y.m.localeCompare(x.m));
  return <details className="facts"><summary>{f.length} ekstre yüklü{miss.length ? `, ${miss.length} eksik` : ''}</summary>{all.map((x) => <Row key={x.m} title={monthLabel(x.m)} value={x.v === null ? <span className="err">Eksik</span> : tl(x.v)} />)}{miss.length > 0 && <p className="muted">Eksik ayların ekstresini yüklersen araya kendiliğinden yerleşir.</p>}</details>;
}
export function Accounts({ s, today }: { s: State; today: string }) {
  const [acc, setAcc] = useState<Account | 'new' | null>(null), [fx, setFx] = useState<Fixed | 'new' | null>(null);
  return <div className="cols"><div className="col">
    <Card title="Hesaplar ve kartlar" action={<button className="ghost" onClick={() => setAcc('new')}>Hesap ekle</button>}>{s.accounts.map((a) => { const c = a.type === 'credit', st = c ? L.statements(s, a, today) : [], open = c ? L.openPeriod(s, a, today) : null; const due = st.filter((x) => x.closed && x.remaining > 0);
      return <div className="acc" key={a.id}><div><h3>{a.name}</h3><button className="ghost" aria-label={`${a.name}, düzenle`} onClick={() => setAcc(a)}>Düzenle</button></div><div className="two">{c ? <><span>Kesilen ekstre<b>{tl(due.reduce((n, x) => n + x.remaining, 0))}</b>{due[0] && `Son ödeme ${dateLabel(due[0].due)}`}</span><span>Yeni dönem<b>{tl(open!.amount)}</b>{open!.carried ? `${tl(open!.carried)} önceki borçtan, kesim ` : 'Kesim '}{dateLabel(open!.cut)}</span><span>Gelecek taksitler<b>{tl(st.filter((x) => x.cut > open!.cut).reduce((n, x) => n + x.remaining, 0))}</b></span></> : <span>Bakiye<b>{tl(L.balance(s, a, today))}</b>{a.facts?.length ? `${dateLabel(L.lastFact(a)!.cut)} dökümüne göre` : ''}</span>}</div>{c && <Facts a={a} />}</div>; })}{!s.accounts.length && <Empty>Henüz hesap yok.</Empty>}</Card>
    <Savings s={s} today={today} />
    <Card title="Sabit ödemeler" sub="Kira, fatura, abonelik" action={s.accounts.length ? <button className="ghost" onClick={() => setFx('new')}>Ödeme ekle</button> : undefined}>{[...s.fixed].sort((a, b) => a.day - b.day).map((f) => <Row key={f.id} title={f.name} sub={`Her ayın ${f.day}. günü, ${s.accounts.find((a) => a.id === f.accountId)?.name ?? ''}`} value={tl(f.amount)} onClick={() => setFx(f)} />)}{s.fixed.length > 0 ? <Row strong title="Aylık toplam" value={tl(s.fixed.filter((f) => !f.endMonth || f.endMonth >= addMonths(monthOf(today), 1)).reduce((n, f) => n + f.amount, 0))} /> : <Empty>{s.accounts.length ? 'Her ay tekrarlayan ödemelerini ekle, ay sonu tahminine girsin.' : 'Önce bir hesap ekle.'}</Empty>}<RecurringHints s={s} today={today} add={(f) => update((x) => ({ ...x, fixed: [...x.fixed, { ...f, id: uid() }] }), `${f.name} sabit ödemelere eklendi`)} /></Card>
  </div><div className="col"><Backup s={s} /></div>
    {acc && <AccountForm s={s} a={acc === 'new' ? undefined : acc} today={today} onClose={() => setAcc(null)} />}{fx && <FixedForm s={s} f={fx === 'new' ? undefined : fx} today={today} onClose={() => setFx(null)} />}</div>;
}
