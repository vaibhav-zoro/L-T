// The rules for recording work. The server and the browser both use them.
import type { Item, Model, Offcut, Progress, StageId, State } from './types.ts';
import { STAGE } from './stages.ts';
import { startedAfter } from './work.ts';
import { partsArea } from './stock.ts';

export interface WorkRequest { unit: string; stage: StageId; ids: string[]; action: 'start' | 'finish' | 'hold' | 'resume' | 'undo'; note?: string; offcut?: { L: number; W: number } }
export interface WorkResult { items: Record<string, Progress>; offcut?: Offcut; log: string }
const NEEDS: Record<WorkRequest['action'], Item['state'][]> = { start: ['ready'], finish: ['run'], hold: ['run', 'ready'], resume: ['hold'], undo: ['done', 'run', 'hold'] };
const PAST = { start: 'Started', finish: 'Finished', hold: 'Put on hold', resume: 'Resumed', undo: 'Undid' };

/** Checks a request against the current state and returns what to save. Throws a sentence for the user when it is not allowed. */
export function recordWork(state: State, m: Model, r: WorkRequest, by: string, now: string, newId: string): WorkResult {
  const unit = m.byId[r.unit], stage = unit?.stages[r.stage]; if (!stage || !Array.isArray(r.ids) || !r.ids.length) throw new Error('This work was not found. Reload and try again.');
  const note = String(r.note || '').trim().slice(0, 300), items: Record<string, Progress> = {}; let offcut: Offcut | undefined;
  if (r.action === 'hold' && !note) throw new Error('Enter the reason for the hold.');
  for (const id of r.ids) {
    const i = stage.items.find((x) => x.id === id); if (!i) throw new Error(`${id} was not found. Reload and try again.`);
    if (!NEEDS[r.action]?.includes(i.state)) throw new Error(i.state === 'wait' ? `${i.label} cannot start yet. ${i.why}.` : `${i.label} was already changed by someone else.`);
    if (r.action === 'start') items[id] = { s: now, f: null, h: null, by };
    else if (r.action === 'finish') items[id] = { f: now, by, ...(note ? { r: note } : {}) };
    else if (r.action === 'hold') items[id] = { h: note, by };
    else if (r.action === 'resume') items[id] = { h: null, by };
    else {
      const later = i.state === 'done' ? startedAfter(unit, r.stage, id) : []; if (later.length) throw new Error(`${i.label} cannot be undone because later work has started. ${later[0]}.`);
      items[id] = i.state === 'done' ? { f: null } : i.state === 'hold' ? { h: null } : { s: null };
      if (i.state === 'done' && r.stage === 'cut') { const o = Object.values(state.offcuts).find((x) => x.unit === r.unit && x.nest === id); if (o && m.usedBy['off~' + o.id]) throw new Error(`${i.label} cannot be undone because its offcut ${o.code} is already used.`); }
    }
  }
  if (r.action === 'finish' && r.offcut) {
    const i = stage.items.find((x) => x.id === r.ids[0])!, p = i.nest?.piece, L = Math.max(+r.offcut.L, +r.offcut.W), W = Math.min(+r.offcut.L, +r.offcut.W);
    if (r.stage !== 'cut' || r.ids.length > 1 || !p?.L) throw new Error('An offcut can only be saved for one plate nest at a time.');
    if (!(W > 0)) throw new Error('Enter the length and width of the offcut.');
    if (L > Math.max(p.L, p.W) || W > Math.min(p.L, p.W)) throw new Error(`The offcut is larger than the plate (${p.L} × ${p.W} mm).`);
    const left = (p.L * p.W) / 1e6 - partsArea(i.nest!); if ((L * W) / 1e6 > left + 0.01) throw new Error(`The offcut is ${((L * W) / 1e6).toFixed(1)} m², but only ${Math.max(0, left).toFixed(1)} m² of the plate is left after the parts of this nest.`);
    const root = p.code.replace(/-C\d+$/, ''), n = Math.max(0, ...Object.values(state.offcuts).map((o) => o.code.startsWith(root + '-C') ? +o.code.slice(root.length + 2) || 0 : 0)) + 1;
    offcut = { id: newId, code: `${root}-C${n}`, from: p.code, th: p.th, gr: p.gr, L, W, unit: r.unit, nest: i.id, at: now, ...(p.grin && p.grin !== 'added' ? { grin: p.grin } : {}) };
  }
  const what = r.ids.length === 1 ? stage.items.find((x) => x.id === r.ids[0])!.label : `${r.ids.length} items`;
  return { items, offcut, log: `${PAST[r.action]} ${what} in ${STAGE[r.stage].name.toLowerCase()}, unit ${r.unit}${r.action === 'hold' ? `: ${note}` : ''}${offcut ? `. Offcut ${offcut.code} saved` : ''}` };
}

/** Merges a change into a record. null values are kept: they mean "cleared". */
export function merge<T>(into: any, change: any): T {
  const out = into && typeof into === 'object' && !Array.isArray(into) ? { ...into } : {};
  for (const [k, v] of Object.entries(change)) { if (k === '__proto__') continue; out[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(out[k], v) : v; }
  return out;
}
