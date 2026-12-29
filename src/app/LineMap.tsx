// The route of the steel through the yard, drawn like a metro line. The line fills as work moves along it.
import type { StageId, StageInfo, Status, Unit } from '../core/types.ts';
import { shareDone } from '../core/plan.ts';
import { STAGE, STAGES } from '../core/stages.ts';
import { useApp } from './store.tsx';
import { pct } from './parts.tsx';

export interface Stop { id: StageId; share: number; done: number; n: number; status: Status; note: string }
/** Adds up a stage over the chosen units. */
export function stops(units: Unit[]): Partial<Record<StageId, Stop>> {
  const out: Partial<Record<StageId, Stop>> = {};
  for (const s of STAGES) {
    const list = units.map((u) => u.stages[s.id]).filter(Boolean) as StageInfo[]; if (!list.length) continue;
    const sum = (k: keyof StageInfo['count']) => list.reduce((a, x) => a + x.count[k], 0), done = sum('done'), n = list.reduce((a, x) => a + x.n, 0), late = Math.max(0, ...list.filter((x) => !x.finished).map((x) => x.late));
    const status: Status = done === n ? 'done' : sum('hold') ? 'hold' : late ? 'late' : list.some((x) => x.started) ? 'run' : sum('ready') ? 'ready' : 'wait';
    const note = done === n ? 'Finished' : [sum('hold') && `${sum('hold')} on hold`, sum('run') && `${sum('run')} in progress`, sum('ready') && `${sum('ready')} ready`].filter(Boolean)[0] || (late ? `${late} ${late === 1 ? 'day' : 'days'} late` : 'Waiting');
    out[s.id] = { id: s.id, share: shareDone(list.flatMap((x) => x.items)), done, n, status, note };
  }
  return out;
}
type P = [number, number];
const AT: Record<StageId, P> = { stores: [66, 170], blast: [214, 170], cut: [372, 90], pcut: [372, 250], sub: [530, 90], pproc: [530, 250], panel: [690, 170], unit: [832, 170], paint: [960, 170], erect: [1076, 170], sup: [372, 392], esup: [690, 392], pad: [372, 522], epad: [690, 522] };
/** Straight runs with one 45 degree bend. */
const joinUnit = ([x1, y1]: P) => `M${x1} ${y1}H748L766 ${y1 - 18}V188L784 170H832`;
const route = ([x1, y1]: P, [x2, y2]: P) => { const d = Math.abs(y2 - y1); return d === 0 ? `M${x1} ${y1}H${x2}` : y1 === 170 && x1 < 600 ? `M${x1} ${y1}h${(x2 - x1 - d) / 2}L${x2 - (x2 - x1 - d) / 2} ${y2}H${x2}` : `M${x1} ${y1}H${x2 - Math.min(d, x2 - x1) - 0}L${x2} ${y2}`; };
const LINKS: [StageId, StageId][] = [['stores', 'blast'], ['blast', 'cut'], ['blast', 'pcut'], ['cut', 'sub'], ['pcut', 'pproc'], ['sub', 'panel'], ['pproc', 'panel'], ['sup', 'esup'], ['pad', 'epad'], ['esup', 'unit'], ['epad', 'unit'], ['panel', 'unit'], ['unit', 'paint'], ['paint', 'erect']];

export function LineMap({ units, unit }: { units: Unit[]; unit?: string }) {
  const { go } = useApp(), at = stops(units), list = STAGES.filter((s) => at[s.id]), empty = !list.length, show = empty ? STAGES.filter((s) => !['sup', 'pad', 'esup', 'epad'].includes(s.id)) : list;
  const h = at.pad ? 600 : at.sup ? 470 : 330, open = (id: StageId) => go('work', { stage: id, ...(unit ? { unit } : {}) });
  const words = (id: StageId) => at[id] ? `${STAGE[id].name}: ${at[id]!.done} of ${at[id]!.n} finished. ${at[id]!.note}` : STAGE[id].name;
  return <div className="linemap">
    <svg viewBox={`0 0 1140 ${h}`} role="group" aria-label="Stages of the work, in order">
      {LINKS.filter(([a, b]) => show.some((s) => s.id === a) && show.some((s) => s.id === b)).map(([a, b]) => { const d = b === 'unit' && a !== 'panel' ? joinUnit(AT[a]) : route(AT[a], AT[b]); return <g key={a + b}><path d={d} className="track" /><path d={d} className="flow" pathLength={1} strokeDasharray={`${at[a]?.share || 0} 2`} /></g>; })}
      {show.map((s) => { const [x, y] = AT[s.id], p = at[s.id]; return <g key={s.id} className={`stop ${p?.status || 'wait'}`} transform={`translate(${x} ${y})`} {...(p ? { role: 'button', tabIndex: 0, 'data-stage': s.id, 'aria-label': words(s.id), onClick: () => open(s.id), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(s.id); } } } : {})}>
        <rect x="-62" y="-60" width="124" height="126" fill="transparent" /><circle r="25" />{p && <text className="in" y="5.5">{p.status === 'done' ? '✓' : p.share ? pct(p.share) : ''}</text>}
        <text className="name" y="-37">{s.short}</text>{p && <><text className="sum" y="48">{p.done} of {p.n}</text><text className="note" y="66">{p.note}</text></>}</g>; })}
    </svg>
    <ol className="linelist">{show.map((s) => { const p = at[s.id]; return <li key={s.id} className={p?.status || 'wait'}><button disabled={!p} onClick={() => open(s.id)}><i>{p ? p.status === 'done' ? '✓' : p.share ? pct(p.share) : '' : ''}</i><span><b>{s.name}</b><small>{p ? `${p.done} of ${p.n}. ${p.note}` : ''}</small></span></button></li>; })}</ol>
  </div>;
}
/** One small square for each stage. */
export const Strip = ({ u }: { u: Unit }) => <span className="strip" role="img" aria-label={STAGES.filter((s) => u.stages[s.id]).map((s) => `${s.name} ${pct(u.stages[s.id]!.share)}`).join(', ')}>{STAGES.map((s) => { const x = u.stages[s.id]; return <i key={s.id} className={x ? x.status : 'off'} title={x ? `${s.name}: ${x.count.done} of ${x.n}` : `${s.name}: none`}>{x && x.share > 0 && x.share < 1 && <b style={{ height: `${x.share * 100}%` }} />}</i>; })}</span>;
