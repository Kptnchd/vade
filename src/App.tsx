import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { State, Tx } from './domain/types.ts';
import { emptyState } from './domain/types.ts';
import { dateLabel, monthName, monthOf, todayIso } from './domain/dates.ts';
import { forecast, regularNet, sortedPayslips, type PayMonth } from './domain/ledger.ts';
import { demoState } from './domain/demo.ts';
import { forgetBroken, previous, replaceAll, update, useStore } from './store.ts';
import { salvage } from './domain/validate.ts';
import { saveFile } from './files.ts';
import { Overview, OverviewHero } from './screens/Overview.tsx';
import { Spending, SpendingHero } from './screens/Spending.tsx';
import { Prices, PricesHero } from './screens/Prices.tsx';
import { Income, IncomeHero } from './screens/Income.tsx';
import { AccountForm, Accounts, AccountsHero } from './screens/Accounts.tsx';
import { TxForm } from './screens/TxForm.tsx';
import { Upload } from './screens/Upload.tsx';
import { Vehicle, VehicleHero, type Preset } from './screens/Vehicle.tsx';
import { WhatIf } from './screens/Extras.tsx';
import { receiptDraft, type Receipt } from './parsers/receipt.ts';
import { uid } from './domain/importer.ts';
import { Confirm, Toast, tl0 } from './ui.tsx';

const TABS = [['ozet', 'Özet'], ['harcama', 'Harcama'], ['fiyatlar', 'Fiyatlar'], ['arac', 'Araç'], ['gelir', 'Gelir'], ['hesaplar', 'Hesaplar']] as const;
const fromHash = () => TABS.find(([k]) => `#${k}` === location.hash)?.[0] ?? 'ozet';

/** Beklenmeyen hatada boş ekran yerine yedek alma yolu gösterir. */
export class Guard extends Component<{ children: ReactNode }, { error: string; msg: string }> {
  state = { error: '', msg: '' };
  static getDerivedStateFromError(e: unknown) { return { error: String((e as Error)?.message ?? e) }; }
  render() {
    if (!this.state.error) return this.props.children;
    const data = () => { try { return localStorage.getItem('vade-v1') ?? ''; } catch { return ''; } };
    const load = (x?: State | null) => { if (!x) return this.setState({ error: 'Bu dosya sağlam bir Vade yedeği değil.' }); update(() => x); location.reload(); };
    return <main className="wrap"><section className="card form"><h2>Bir şeyler ters gitti</h2><p>Kayıtların silinmedi. Önce yedek al, sonra sayfayı yenile.</p><p className="muted">{this.state.error}</p><div className="btns"><button className="btn pri" onClick={async () => this.setState({ msg: (await saveFile('vade-yedek.json', data(), 'application/json')) === 'copy' ? data() : '' })}>Yedek al</button><button className="btn" onClick={() => location.reload()}>Sayfayı yenile</button><label className="btn file">Yedekten yükle<input type="file" accept=".json,application/json" onChange={async (e) => { try { load(salvage(JSON.parse(await e.target.files![0].text()))?.state); } catch { load(); } }} /></label>{previous() && <button className="btn" onClick={() => load(previous())}>Önceki kayıtlara dön</button>}</div>{this.state.msg && <textarea readOnly value={this.state.msg} aria-label="Yedek metni" />}</section></main>;
  }
}
/** Bordro gelmeden maaşı işaretler. Bordro yüklenince yerini gerçek tutar alır. */
const markSalary = (s: State, m: PayMonth): State => ({ ...s, txs: [...s.txs, { id: uid(), date: m.date, kind: 'income', accountId: s.settings.mainAccountId!, amount: regularNet(sortedPayslips(s).at(-1)!), title: 'Maaş (bordro bekleniyor)', payslip: m.period, source: 'payslip' }] });

export function App() {
  const { state: s, saveFailed, broken, dropped } = useStore();
  const [tab, setTab] = useState<string>(fromHash), [today, setToday] = useState(todayIso), [month, setMonth] = useState(monthOf(today)), was = useRef(monthOf(today));
  const [tx, setTx] = useState<Tx | 'new' | null>(null), [up, setUp] = useState(false), [acc, setAcc] = useState(false), [what, setWhat] = useState(false), [preset, setPreset] = useState<Preset>(), [carId, setCarId] = useState(''), [paste, setPaste] = useState('');
  const [queue, setQueue] = useState<Receipt[]>([]), [done, setDone] = useState(0), [brokenText, setBrokenText] = useState('');
  const cur = queue[done], draft = useMemo(() => (cur ? receiptDraft(s, cur, today, uid()) : undefined), [cur]);
  const next = () => { if (done + 1 < queue.length) setDone(done + 1); else { setQueue([]); setPaste(''); } };
  useEffect(() => {
    const h = () => setTab(fromHash()), v = () => { const t = todayIso(), m = monthOf(t); setToday(t); if (m !== was.current) { const old = was.current; was.current = m; setMonth((x) => (x === old ? m : x)); } };
    addEventListener('hashchange', h); document.addEventListener('visibilitychange', v); const clock = setInterval(v, 60000);
    return () => { removeEventListener('hashchange', h); document.removeEventListener('visibilitychange', v); clearInterval(clock); };
  }, []);
  useEffect(() => { const mq = matchMedia('(prefers-color-scheme: dark)'), host = document.documentElement.dataset.host; const set = () => { document.documentElement.dataset.theme = s.settings.theme ?? (host || (mq.matches ? 'dark' : 'light')); }; set(); mq.addEventListener('change', set); return () => mq.removeEventListener('change', set); }, [s.settings.theme]);
  const go = (t: string) => { location.hash = t; setTab(t); scrollTo(0, 0); };
  const car = s.cars?.find((c) => c.id === carId) ?? s.cars?.[0];
  const add = () => (s.accounts.length ? setTx('new') : setAcc(true));
  const edit = (id: string) => { const t = s.txs.find((x) => x.id === id); if (t) setTx(t); };
  const nothing = !s.accounts.length && !s.payslips.length && !s.txs.length;
  const missing = tab === 'ozet' && !nothing ? forecast(s, today).missingPay : [], base = sortedPayslips(s).at(-1);
  const nav = TABS.map(([k, t]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>{t}</button>);
  return <><header><div className="top wrap"><div className="logo">Vade</div><nav aria-label="Ana menü">{nav}</nav><span className="stat">{dateLabel(today)}</span><button className="btn" onClick={add}>İşlem ekle</button><button className="btn" onClick={() => setUp(true)}>Belge yükle</button></div>
    {tab === 'ozet' ? (nothing ? <div className="hero wrap"><div><h1>Hoş geldin</h1><div className="big sm">Belgelerini yükle</div><p>Ekstrelerini, hesap dökümünü ve bordrolarını birlikte seç. Hesapların ve kartların kendiliğinden açılır.</p></div></div> : <OverviewHero s={s} today={today} />) : tab === 'harcama' ? <SpendingHero s={s} month={month} today={today} /> : tab === 'fiyatlar' ? <PricesHero s={s} /> : tab === 'arac' ? <VehicleHero s={s} car={car} today={today} /> : tab === 'gelir' ? <IncomeHero s={s} /> : <AccountsHero s={s} today={today} />}</header>
    <main className="wrap">
      {saveFailed && <div className="note w" role="alert">Tarayıcı kayıt yapmaya izin vermiyor. Sayfayı kapatırsan girdiklerin kaybolur. Hesaplar sayfasından yedek al.</div>}
      {broken && <div className="note w" role="alert"><span>{dropped ? <><b>{dropped} bozuk kayıt atlandı, kalanların hepsi yerinde.</b> İstersen eski hâlini indirip sakla.</> : <><b>Eski kayıtların okunamadı, ama silinmedi.</b> Bozuk kaydı indirip sakla, sonra son yedeğini Hesaplar sayfasından yükle.</>}</span><span className="btns"><button className="btn" onClick={async () => { if ((await saveFile('vade-bozuk-kayit.txt', broken, 'text/plain')) === 'copy') setBrokenText(broken); }}>Bozuk kaydı indir</button><button className="btn" onClick={() => go('hesaplar')}>Yedekten yükle</button><button className="btn" onClick={forgetBroken}>Kapat</button></span>{brokenText && <textarea readOnly aria-label="Bozuk kayıt" value={brokenText} />}</div>}
      {s.demo && <div className="note"><span>Örnek verilere bakıyorsun. Kendi kayıtlarına başlamadan önce bunları temizle.</span><Confirm className="btn" label="Örnekleri temizle" sure="Evet, hepsini temizle" onYes={() => replaceAll(() => emptyState(), 'Örnek veriler temizlendi')} /></div>}
      {missing.length > 0 && base && <div className="note"><span>{missing.map((m) => monthName(m.period)).join(', ')} {missing.length > 1 ? 'maaşları' : 'maaşı'} kayıtlı değil, bakiyen eksik görünüyor olabilir. Bordro yanında yoksa düzenli tutarı ({tl0(regularNet(base))}) yattı sayabilirim, bordroyu yükleyince düzelir.</span><span className="btns"><button className="btn pri" onClick={() => setUp(true)}>Bordro yükle</button>{s.settings.mainAccountId && <button className="btn" onClick={() => update((x) => missing.reduce(markSalary, x), 'Maaş yattı olarak işaretlendi')}>Yattı say</button>}</span></div>}
      {tab === 'ozet' && !nothing && <div className="quick"><button className="btn pri" onClick={() => setUp(true)}>Belge yükle</button><button className="btn" onClick={add}>İşlem ekle</button><button className="btn try" onClick={() => setWhat(true)}>Alırsam ne olur?</button></div>}
      {nothing && tab === 'ozet' ? <div className="btns"><button className="btn pri" onClick={() => setUp(true)}>Belge yükle</button><button className="btn" onClick={() => setAcc(true)}>Hesap ekle</button><button className="btn" onClick={() => update(() => demoState(today))}>Örnek verilerle dene</button></div>
        : tab === 'ozet' ? <Overview s={s} today={today} go={go} edit={edit} /> : tab === 'harcama' ? <Spending s={s} month={month} setMonth={setMonth} today={today} edit={setTx} /> : tab === 'fiyatlar' ? <Prices s={s} /> : tab === 'arac' ? <Vehicle s={s} car={car} pick={setCarId} today={today} edit={edit} add={(p) => { setPreset(p); setTx('new'); }} /> : tab === 'gelir' ? <Income s={s} upload={() => setUp(true)} /> : <Accounts s={s} today={today} />}
    </main><nav className="bottom" aria-label="Ana menü">{nav}</nav>
    {tx && <TxForm s={s} tx={tx === 'new' ? undefined : tx} preset={preset} today={today} onClose={() => { setTx(null); setPreset(undefined); }} />}{acc && <AccountForm s={s} today={today} onClose={() => setAcc(false)} />}{what && <WhatIf s={s} today={today} onClose={() => setWhat(false)} />}
    {cur && draft && <TxForm key={draft.tx.id} s={s} draft={draft.tx} match={draft.match} step={queue.length > 1 ? ` (${done + 1}/${queue.length})` : ''} note={[cur.date ? '' : 'Fişin tarihi okunamadı, tarihi kontrol et.', draft.tx.accountId ? '' : 'Hangi kartla ödediğin fişte yazmıyor, hesabı seç.', cur.note].filter(Boolean).join(' ')} today={today} onClose={next} quit={() => setQueue([])} />}
    {up && <Upload s={s} today={today} paste={paste} setPaste={setPaste} receipts={(r) => { setUp(false); setDone(0); setQueue(r); }} onClose={() => setUp(false)} manual={() => { setUp(false); add(); }} goIncome={() => { setUp(false); go('gelir'); }} />}
    <Toast /></>;
}
