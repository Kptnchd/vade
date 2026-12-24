import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { validDate } from './domain/dates.ts';
import { toKurus } from './parsers/number.ts';
import { closeToast, undo, useStore } from './store.ts';
const nf = (d: number) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = nf(0), f1 = nf(1), f2 = nf(2);
export const tl = (k: number) => `${k < 0 ? '−' : ''}${(Math.abs(k) % 100 ? f2 : f0).format(Math.abs(k) / 100)} ₺`;
export const tl0 = (k: number) => { const r = Math.round(k / 100); return `${r < 0 ? '−' : ''}${f0.format(Math.abs(r))} ₺`; };
export const bin = (k: number) => f1.format(k / 100000);
export const num = (n: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(n);
export const pct = (n: number) => `${n < 0 ? '−' : '+'}%${f1.format(Math.abs(n))}`;
export const plain = (k: number) => (k / 100).toFixed(2).replace('.', ',').replace(',00', '');

export function Card({ title, sub, action, children }: { title: string; sub?: string; action?: ReactNode; children: ReactNode }) {
  return <section className="card"><div className="card-head"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>{action}</div>{children}</section>;
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
export function Row({ title, sub, value, onClick, strong }: { title: ReactNode; sub?: ReactNode; value: ReactNode; onClick?: () => void; strong?: boolean }) {
  const c = <><span className="row-t">{title}{sub && <small>{sub}</small>}</span><span className="row-v">{value}</span></>;
  return onClick ? <button type="button" className="row" onClick={onClick}>{c}</button> : <div className={`row${strong ? ' strong' : ''}`}>{c}</div>;
}
export function HBars({ items, onPick, picked }: { items: { name: string; amount: number }[]; picked?: string; onPick?: (n: string) => void }) {
  const max = Math.max(1, ...items.map((i) => i.amount));
  return <div className="hbars">{items.map((i) => { const c = <><span className="hb-l"><span>{i.name}</span><b>{tl(i.amount)}</b></span><span className="hb-t"><span style={{ width: `${Math.max(0, (i.amount / max) * 100)}%` }} /></span></>; return onPick ? <button type="button" key={i.name} aria-pressed={picked === i.name} onClick={() => onPick(i.name)}>{c}</button> : <div key={i.name}>{c}</div>; })}</div>;
}
export interface Seg { v: number; c: string }
export function Bars({ items, label }: { items: { name: string; total: string; segs: Seg[] }[]; label: string }) {
  const max = Math.max(1, ...items.map((i) => i.segs.reduce((n, s) => n + s.v, 0)));
  return <div className="bars" role="img" aria-label={`${label}: ${items.map((i) => `${i.name} ${i.total}`).join(', ')}`}>{items.map((i, k) => <div key={k}><b>{i.total}</b><div className="stack">{i.segs.filter((s) => s.v > 0).map((s, j) => <span key={j} style={{ height: (s.v / max) * 130, background: s.c }} />)}</div><span>{i.name}</span></div>)}</div>;
}
export const Legend = ({ items }: { items: [string, string][] }) => <div className="legend">{items.map(([c, t]) => <span key={t}><i style={{ background: c }} />{t}</span>)}</div>;

export function Toast() {
  const { toast, canUndo } = useStore();
  return toast ? <div className="toast" role="status"><span>{toast}</span>{canUndo && <button type="button" onClick={undo}>Geri al</button>}<button type="button" aria-label="Bildirimi kapat" onClick={closeToast}>×</button></div> : null;
}
/** Bir alan değiştirildiyse kapatmadan önce sorar. Geri tuşu ve Escape de aynı yoldan geçer. */
export function Modal({ keep, title, onClose, children, wide, ask, askText = 'Yazdıkların kaydedilmedi.' }: { keep?: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean; ask?: boolean; askText?: string }) {
  const { toast } = useStore(), born = useRef(keep ? '' : toast); if (!toast) born.current = '';
  const ref = useRef<HTMLDialogElement>(null), head = useRef<HTMLHeadingElement>(null), dirty = useRef(false), done = useRef(false), [asking, setAsking] = useState(false);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null, d = ref.current!; if (!d.open) d.showModal(); head.current?.focus();
    return () => { setTimeout(() => { if (from?.isConnected && !document.querySelector('dialog[open]')) from.focus(); }); };
  }, []);
  const close = () => { if ((ask ?? dirty.current) && !asking) { setAsking(true); return; } done.current = true; onClose(); };
  return <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onInput={() => { dirty.current = true; }} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); close(); }} onClose={(e) => { if (e.target === ref.current && !done.current) { if (ask ?? dirty.current) { ref.current?.showModal(); setAsking(true); } else onClose(); } }}>
    <div className="m-head"><h2 ref={head} tabIndex={-1}>{title}</h2><button type="button" className="ghost" onClick={close}>Kapat</button></div>
    {asking && <div className="note w ask" role="alert"><span>{askText} Çıkılsın mı?</span><span className="btns"><button type="button" className="btn" autoFocus onClick={() => setAsking(false)}>Devam et</button><button type="button" className="btn bad" onClick={() => { done.current = true; onClose(); }}>Çık</button></span></div>}
    {toast && toast !== born.current && <Toast />}{children}</dialog>;
}
/** İki dokunuşla çalışan silme düğmesi */
export function Confirm({ label, sure, onYes, className = 'btn bad' }: { label: string; sure: string; onYes: () => void; className?: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => { if (!on) return; const t = setTimeout(() => setOn(false), 6000); return () => clearTimeout(t); }, [on]);
  return <button type="button" className={`${className}${on ? ' armed' : ''}`} onClick={() => { if (on) { setOn(false); onYes(); } else setOn(true); }}>{on ? sure : label}</button>;
}
/** Klavyeyle yazarken ara değerler kaybolmasın diye taslağı kendi tutar. */
export function DateField({ id, value, onChange, max }: { id?: string; value: string; onChange: (v: string) => void; max?: string }) {
  const ref = useRef<HTMLInputElement>(null), ok = (v: string) => validDate(v) && v >= '2000-01-01' && v <= (max ?? '2099-12-31');
  useEffect(() => { if (ref.current && document.activeElement !== ref.current) ref.current.value = value; }, [value]);
  return <input ref={ref} id={id} type="date" defaultValue={value} max={max ?? '2099-12-31'} min="2000-01-01" onChange={(e) => { if (ok(e.target.value)) onChange(e.target.value); }} onBlur={(e) => { if (!ok(e.target.value)) e.target.value = value; }} />;
}
export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>;
}
/** Metin olarak düzenlenen tutar. Okunamayan metinde null bildirir. */
export function Money({ id, value, onChange, required, label }: { id?: string; value: number | null; onChange: (v: number | null) => void; required?: boolean; label?: string }) {
  const [text, setText] = useState(value === null ? '' : plain(value));
  const last = useRef(value), box = useRef<HTMLInputElement>(null);
  // Kullanıcı yazarken metne asla dokunulmaz.
  useEffect(() => { if (value !== last.current && document.activeElement !== box.current) { last.current = value; setText(value === null ? '' : plain(value)); } }, [value]);
  const bad = text.trim() !== '' && toKurus(text) === null;
  return <><input ref={box} id={id} aria-label={label} inputMode="decimal" autoComplete="off" placeholder="0,00" value={text} required={required} aria-invalid={bad} onChange={(e) => { setText(e.target.value); const v = toKurus(e.target.value); last.current = v; onChange(v); }} />{bad && <small className="err">Tutarı 1.250,00 biçiminde yaz</small>}</>;
}
export const Select = ({ id, value, onChange, options, label }: { id?: string; label?: string; value: string; onChange: (v: string) => void; options: (string | [string, string])[] }) =>
  <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => { const [v, t] = typeof o === 'string' ? [o, o] : o; return <option key={v} value={v}>{t}</option>; })}</select>;
