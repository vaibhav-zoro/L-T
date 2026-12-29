// Planned and actual dates as bars.
import type { ReactNode } from 'react';
import type { Status, Unit } from '../core/types.ts';
import { addDays, daysBetween } from '../core/dates.ts';
import { STAGES } from '../core/stages.ts';
import { useApp } from './store.tsx';
import { date, plural, Tag } from './parts.tsx';

export interface Row { key: string; name: ReactNode; planned: [string, string]; started: string; end: string; finished: string; status: Status; end2?: ReactNode; below?: boolean }
export function Gantt({ rows }: { rows: Row[] }) {
  const { m } = useApp(), all = rows.flatMap((r) => [r.planned[0], r.planned[1], r.started, r.end]).concat(m.today).filter(Boolean).sort(), from = all[0], to = all[all.length - 1], span = daysBetween(to, from) + 1, x = (d: string) => (daysBetween(d, from) / span) * 100, w = (a: string, b: string) => Math.max(0.6, ((daysBetween(b, a) + 1) / span) * 100);
  const from1 = (r: Row) => [addDays(r.end, -daysBetween(r.planned[1], r.planned[0])), m.today].sort()[1] > r.end ? r.end : [addDays(r.end, -daysBetween(r.planned[1], r.planned[0])), m.today].sort()[1];
  const step = Math.max(1, Math.ceil(span / 6)), ticks = Array.from({ length: Math.ceil(span / step) }, (_, i) => addDays(from, i * step)).filter((d) => x(d) < 93);
  return <div className="gantt"><div className="g-row g-head"><span /><div>{ticks.map((d) => <small key={d} style={{ left: `${x(d)}%` }}>{date(d, false)}</small>)}</div><span /></div>
    {rows.map((r) => <div key={r.key} className={`g-row${r.below ? ' g-sub' : ''}`}><span>{r.name}</span><div>
      <i className="g-plan" style={{ left: `${x(r.planned[0])}%`, width: `${w(r.planned[0], r.planned[1])}%` }} title={`Planned ${date(r.planned[0])} to ${date(r.planned[1])}`} />
      {r.started && <i className={`g-real ${r.status}`} style={{ left: `${x(r.started)}%`, width: `${w(r.started, r.finished || m.today)}%` }} title={`Started ${date(r.started)}${r.finished ? `, finished ${date(r.finished)}` : ''}`} />}
      {!r.finished && r.end && <i className="g-left" style={{ left: `${x(r.started ? m.today : from1(r))}%`, width: `${w(r.started ? m.today : from1(r), r.end)}%` }} title={`Expected finish ${date(r.end)}`} />}
      <b style={{ left: `${x(m.today) + 50 / span}%` }} /></div><span>{r.end2}</span></div>)}
    <p className="dim keys"><span><i className="g-plan" />Planned</span><span><i className="g-real run" />Actual</span><span><i className="g-left" />Expected to finish</span><span><i className="g-today" />Today</span></p></div>;
}
export const stageRows = (u: Unit, below = false): Row[] => STAGES.filter((s) => u.stages[s.id]).map((s) => { const x = u.stages[s.id]!; return { key: `${u.u}-${s.id}`, name: <>{s.no} {s.name}</>, planned: x.planned, started: x.started, end: x.expected, finished: x.finished, status: x.status, below, end2: <><Tag s={x.status} />{x.late > 0 && <small>{plural(x.late, 'day')} {x.finished ? 'late' : 'behind'}</small>}</> }; });
export const StageGantt = ({ u }: { u: Unit }) => <Gantt rows={stageRows(u)} />;
