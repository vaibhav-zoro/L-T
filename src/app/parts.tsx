// Small pieces used on every page.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Page, Status, Unit } from '../core/types.ts';
import { toDate } from '../core/dates.ts';
import { STATUS } from '../core/stages.ts';
import { useApp, type Ask, type Params } from './store.tsx';

const locale = 'en-GB';
export const date = (s?: string | null, year = true) => s ? toDate(s.slice(0, 10)).toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) }) : '';
export const time = (s?: string | null) => s ? new Date(s).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
export const pct = (n: number) => `${n > 0 && n < 0.01 ? '<1' : n < 1 ? Math.min(99, Math.round(n * 100)) : 100}%`;
export const num = (n: number, digits = n < 10 ? 2 : n < 100 ? 1 : 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits });
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const ago = (s: string) => { const h = (Date.now() - Date.parse(s)) / 36e5; return h < 1 ? 'less than an hour' : h < 48 ? plural(Math.round(h), 'hour') : plural(Math.round(h / 24), 'day'); };

export const Tag = ({ s, children }: { s: Status | 'none' | 'plain'; children?: ReactNode }) => <span className={`tag ${s}`}>{children ?? (s === 'none' ? 'No part list' : s === 'plain' ? '' : STATUS[s])}</span>;
export function Bar({ value, planned, s = 'run', label }: { value: number; planned?: number; s?: Status | 'plain'; label?: string }) {
  return <span className="bar" role="img" aria-label={label || `${pct(value)} done${planned != null ? `, ${pct(planned)} planned by today` : ''}`}><i className={s} style={{ width: `${Math.min(100, value * 100)}%` }} />{planned != null && <b style={{ left: `${Math.min(99.4, planned * 100)}%` }} />}</span>;
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h3>{title}</h3>{children}</div>;
export function Head({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) { return <header className="head"><div><h1>{title}</h1>{text && <p>{text}</p>}</div>{children && <div className="row">{children}</div>}</header>; }
export function Figures({ list }: { list: { v: ReactNode; t: string; d?: ReactNode; s?: Status }[] }) { return <dl className="figures">{list.map((f) => <div key={f.t} className={f.s || ''}><dt>{f.t}</dt><dd>{f.v}</dd>{f.d && <dd className="dim">{f.d}</dd>}</div>)}</dl>; }
export function Tabs<T extends string>({ value, onChange, list, label }: { value: T; onChange(v: T): void; list: { id: T; t: string; n?: number }[]; label: string }) {
  return <div className="tabs" role="group" aria-label={label}>{list.map((x) => <button key={x.id} data-tab={x.id} aria-pressed={x.id === value} onClick={() => onChange(x.id)}>{x.t}{x.n != null && <span>{x.n.toLocaleString('en-US')}</span>}</button>)}</div>;
}
export function Link({ to, params, children, className = 'link' }: { to: Page; params?: Params; children: ReactNode; className?: string }) { const { go } = useApp(); return <button className={className} onClick={() => go(to, params)}>{children}</button>; }

export interface Col { t: ReactNode; n?: boolean; w?: string }
/** A table that turns into labelled blocks on a phone. */
export function Table({ cols, rows, className = '' }: { cols: Col[]; rows: { key: string; cells: ReactNode[]; className?: string; below?: ReactNode }[]; className?: string }) {
  return <table className={`stack ${className}`}><thead><tr>{cols.map((c, i) => <th key={i} className={c.n ? 'n' : ''} style={c.w ? { width: c.w } : undefined}>{c.t}</th>)}</tr></thead>
    <tbody>{rows.map((r) => <Fragment key={r.key}><tr className={r.className}>{r.cells.map((c, i) => <td key={i} className={cols[i]?.n ? 'n' : ''} data-l={typeof cols[i]?.t === 'string' ? (cols[i].t as string) : ''}>{c}</td>)}</tr>{r.below && <tr className="below"><td colSpan={cols.length}>{r.below}</td></tr>}</Fragment>)}</tbody></table>;
}
/** Shows the first rows of a long list, with a button for the rest. */
export function useMore(total: number, first = 40, key = '') { const [n, setN] = useState(first); useEffect(() => setN(first), [key, first]); return { n, more: total > n ? <button onClick={() => setN(total)}>Show all {total.toLocaleString('en-US')}</button> : null }; }

export const UnitSelect = ({ value, onChange, all, units }: { value: string; onChange(u: string): void; all?: string; units?: Unit[] }) => { const { m } = useApp(); return <label className="field"><span>Unit</span><select id="unit-select" value={value} onChange={(e) => onChange(e.target.value)}>{all && <option value="">{all}</option>}{(units || m.loaded).map((u) => <option key={u.u} value={u.u}>Unit {u.u}, priority {u.priority}</option>)}</select></label>; };

/** The section at the end of each page that explains its results. */
export function Logic({ rules, example }: { rules: [string, ReactNode][]; example?: ReactNode }) {
  return <section className="logic" aria-labelledby="logic-title"><h2 id="logic-title">How this page is worked out</h2><dl>{rules.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>{example && <p className="worked"><b>With your numbers: </b>{example}</p>}</section>;
}

export function Dialog({ ask, close }: { ask: Ask; close(): void }) {
  const ref = useRef<HTMLDialogElement>(null), form = useRef<HTMLFormElement>(null), [bad, setBad] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  const ok = async () => { if (busy) return; setBad(''); setBusy(true); try { const r = await ask.onOk(Object.fromEntries(new FormData(form.current!)) as Record<string, string>); if (typeof r === 'string') setBad(r); else if (r !== false) close(); } catch (e) { setBad((e as Error).message); } finally { setBusy(false); } };
  // buttons call ok() directly, because some viewers block form submission
  return <dialog ref={ref} onCancel={(e) => { e.preventDefault(); close(); }} aria-labelledby="dialog-title"><form ref={form} onSubmit={(e) => e.preventDefault()} onKeyDown={(e) => { const t = e.target as HTMLInputElement; if (e.key === 'Enter' && t.tagName === 'INPUT' && t.type !== 'checkbox') { e.preventDefault(); ok(); } }}>
    <h2 id="dialog-title">{ask.title}</h2><div className="dialog-body">{ask.body}</div>{bad && <p className="note bad" role="alert">{bad}</p>}
    <div className="dialog-end"><button type="button" id="dialog-ok" className={ask.danger ? 'danger' : 'main'} disabled={busy} onClick={ok}>{busy ? 'Saving' : ask.ok || 'Save'}</button><button type="button" onClick={close}>Cancel</button></div></form></dialog>;
}
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
/** A box that saves when the user leaves it. */
export function Input({ value, onSave, ...p }: { value: string | number; onSave(v: string): void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [v, setV] = useState(String(value)); useEffect(() => setV(String(value)), [value]);
  return <input {...p} value={v} onChange={(e) => { setV(e.target.value); if (p.type === 'date' && e.target.value && e.target.value !== String(value) && /^20\d\d/.test(e.target.value)) onSave(e.target.value); }} onBlur={() => { if (v !== String(value) && p.type !== 'date') onSave(v); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}
