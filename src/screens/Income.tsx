import { useState } from 'react';
import type { State } from '../domain/types.ts';
import * as L from '../domain/ledger.ts';
import { monthLabel, monthName, monthShort } from '../domain/dates.ts';
import { dropPayslip } from '../domain/importer.ts';
import { update } from '../store.ts';
import { Bars, Card, Empty, Legend, Row, Select, bin, num, tl, tl0 } from '../ui.tsx';
export function IncomeHero({ s }: { s: State }) {
  const l = L.sortedPayslips(s), p = l.at(-1), q = l.at(-2);
  if (!p) return <div className="hero wrap"><div><h1>Gelir</h1><div className="big">Bordro yok</div><p>Bordro PDF’ini yükle; maaş, mesai ve ek ödemeler kendiliğinden ayrılsın.</p></div></div>;
  const d = q ? p.netPaid - q.netPaid : 0;
  return <div className="hero wrap"><div><h1>{monthName(p.period)} maaşın, hesabına yatan</h1><div className="big">{tl0(p.netPaid)}</div>{q && <p>{monthName(q.period)} ayından {tl(Math.abs(d))} {d >= 0 ? 'fazla' : 'az'}</p>}</div><div className="stat">Her ay düzenli gelen<b>{tl0(L.regularNet(p))}</b></div></div>;
}
export function Income({ s, upload }: { s: State; upload: () => void }) {
  const all = L.sortedPayslips(s), [pick, setPick] = useState('');
  const p = all.find((x) => x.period === pick) ?? all.at(-1);
  if (!p) return <Card title="Bordrolar"><Empty>Birden fazla bordroyu aynı anda seçebilirsin.</Empty><button className="btn pri" onClick={upload}>Bordro yükle</button></Card>;
  const last = all.slice(-12), ot = last.filter((x) => x.overtimeNet), hrs = ot.reduce((n, x) => n + x.overtimeHours, 0), sum = ot.reduce((n, x) => n + x.overtimeNet, 0);
  const travel = (x: typeof p) => x.extras.filter((e) => /harcirah/.test(L.norm(e.name))).reduce((n, e) => n + e.net, 0);
  const inOut = p.deductions.filter((d) => p.extras.some((e) => e.name === d.name && e.net === d.net)).map((d) => d.name);
  const others = s.txs.filter((t) => t.kind === 'income' && !t.payslip).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  return <div className="cols"><div className="col">
    <Card title={last.length > 1 ? `Son ${last.length} bordro` : 'Bordro'} sub="Hesaba yatan net tutar, bin ₺" action={<button className="ghost" onClick={upload}>Bordro yükle</button>}><Bars label="Yatan net tutar, bin ₺" items={last.map((x) => { const v = L.variableExtras(x).reduce((n, e) => n + e.net, 0), t = travel(x); return { name: monthShort(x.period), total: bin(x.netPaid), segs: [{ v: v - t, c: 'var(--gold)' }, { v: t, c: 'var(--teal)' }, { v: x.overtimeNet, c: 'var(--orange)' }, { v: L.regularNet(x), c: 'var(--dark)' }] }; })} /><Legend items={[['var(--dark)', 'Düzenli'], ['var(--orange)', 'Mesai'], ['var(--teal)', 'Harcırah'], ['var(--gold)', 'İkramiye']]} /></Card>
    <Card title="Mesai" sub={`Son ${last.length} bordro`}>{ot.length ? <><div className="two" style={{ marginBottom: 12 }}><span>Kazanç<b>{tl(sum)}</b></span><span>Süre<b>{num(hrs)} saat</b></span><span>Saati<b>{hrs ? tl(Math.round(sum / hrs)) : '–'}</b></span></div>{[...ot].reverse().map((x) => <Row key={x.period} title={monthLabel(x.period)} sub={`${num(x.overtimeHours)} saat`} value={tl(x.overtimeNet)} />)}</> : <Empty>Bu bordrolarda mesai yok.</Empty>}</Card>
    {others.length > 0 && <Card title="Diğer gelirler">{others.map((t) => <Row key={t.id} title={t.title} sub={t.date.split('-').reverse().join('.')} value={tl(t.amount)} />)}</Card>}
  </div><div className="col">
    <Card title={`${monthLabel(p.period)} bordrosu`} sub={p.verified ? 'Toplamlar tutuyor' : 'Toplamlar tutmuyor, elle onaylandı'}><div style={{ marginBottom: 10 }}><Select label="Bordro seç" value={p.period} onChange={setPick} options={[...all].reverse().map((x): [string, string] => [x.period, monthLabel(x.period)])} /></div>
      <Row title="Maaş" value={tl(p.baseNet)} />{p.overtimeNet > 0 && <Row title="Mesai" sub={`${num(p.overtimeHours)} saat`} value={tl(p.overtimeNet)} />}{p.extras.filter((e) => !inOut.includes(e.name)).map((e) => <Row key={e.name} title={e.name} value={tl(e.net)} />)}{p.deductions.filter((d) => !inOut.includes(d.name)).map((d) => <Row key={d.name} title={d.name} value={tl(-d.net)} />)}<Row strong title="Yatan" value={tl(p.netPaid)} />
      <h3 style={{ margin: '18px 0 8px' }}>Hesaba yatmayan</h3>{p.deductions.filter((d) => inOut.includes(d.name)).map((d) => <Row key={d.name} title={d.name} sub={L.isMeal(d.name) ? 'Karta yüklenir' : 'Senin adına ödenir'} value={tl(d.net)} />)}<Row title="Vergi ve sigorta" sub="Brütten kesilir" value={tl(p.legalDeductions)} />
      <button className="btn bad" style={{ marginTop: 12 }} onClick={() => update((x) => dropPayslip(x, p.period), `${monthLabel(p.period)} bordrosu silindi`)}>Bu bordroyu sil</button></Card>
  </div></div>;
}
