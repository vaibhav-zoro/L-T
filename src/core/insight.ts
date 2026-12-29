// What is there, what is missing, what can be done now, and how each user is doing.
import type { Check, Item, Missing, Model, Nest, Page, Shortage, StageId, StageInfo, State, Unit } from './types.ts';
import { addDays, dayOfStamp, daysBetween } from './dates.ts';
import { STAGE, STAGES, STATUS } from './stages.ts';
import { barNeed, materialName, stockDay } from './stock.ts';
import { plannedShare, shareDone } from './plan.ts';

export const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const whole = (n: number) => Math.ceil(n).toLocaleString('en-US');

export function listShortages(u: Unit): Shortage[] {
  const by: Record<string, { nest: Nest; list: Nest[] }> = {};
  for (const n of u.nests) if (n.match === 'short') (by[materialName(n)] ||= { nest: n, list: [] }).list.push(n);
  return Object.entries(by).map(([key, { nest, list }]) => ({ key, nest, plate: nest.plate, q: list.length, need: count(list.length, nest.plate ? 'plate' : 'bar'), min: nest.plate ? `At least ${plateSizes(list)} mm` : `Longest nest ${whole(Math.max(...list.map(barNeed)))} mm` }));
}
/** The sizes that cover every nest. A size that fits on another one is left out, and sizes of different nests are not mixed. */
function plateSizes(list: Nest[]) {
  const all = list.map((n) => [Math.max(n.L, n.W), Math.min(n.L, n.W)]).sort((a, b) => b[0] - a[0] || b[1] - a[1]), out: number[][] = [];
  for (const s of all) if (!out.some((o) => o[1] >= s[1])) out.push(s);
  return out.slice(0, 3).map(([L, W]) => `${whole(L)} × ${whole(W)}`).join(' or ') + (out.length > 3 ? ' and more' : '');
}

/** The six things a unit needs. */
export function checkUnit(state: State, u: Unit): Check[] {
  const c = u.matchCount, n = u.nests.length, extra = state.setup?.extra?.[u.u], saved = !!state.plan?.u?.[u.u], has = !!u.part, need = 'Needs the part list';
  const mk = (id: Check['id'], name: string, state: Check['state'], text: string, brief: string): Check => ({ id, name, state: has || id === 'part' || id === 'docs' ? state : 'na', text: has || id === 'part' || id === 'docs' ? text : need, brief: has || id === 'part' || id === 'docs' ? brief : '' });
  return [
    mk('part', 'Part list', has ? 'ok' : 'no', has ? `${count(n, 'nest')}, ${u.mt.toFixed(1)} MT` : 'Not uploaded', has ? 'Uploaded' : 'Missing'),
    mk('stock', 'Material', !state.stock ? 'no' : c.short ? (c.short < n ? 'part' : 'no') : 'ok', !state.stock ? 'Stock list not uploaded' : c.short ? `${c.short} of ${n} nests have no plate or bar` : 'Stock covers every nest', !state.stock ? 'No stock list' : c.short ? `${c.short} short` : 'Covered'),
    mk('match', 'Plates confirmed', c.confirmed === n ? 'ok' : c.confirmed ? 'part' : 'no', `${c.confirmed} of ${n} nests confirmed`, `${c.confirmed} of ${n}`),
    mk('docs', 'Drawings', u.drawingsOk ? 'ok' : u.docsIn ? 'part' : 'no', u.docs.length ? `${u.docsIn} of ${u.docs.length} documents received` : u.files.length ? `${count(u.files.length, 'file')} uploaded` : 'None received', u.docs.length ? `${u.docsIn} of ${u.docs.length}` : u.files.length ? count(u.files.length, 'file') : 'None'),
    mk('qty', 'Supports and padeyes', extra ? 'ok' : 'no', extra ? `${extra.sup ? extra.sup + ' MT supports' : 'No supports'}, ${extra.pad ? 'has padeyes' : 'no padeyes'}` : 'Quantity not entered', extra ? 'Entered' : 'Not entered'),
    mk('plan', 'Saved plan', saved ? 'ok' : 'no', saved ? 'Planned dates are fixed' : 'Dates are a draft and can move', saved ? 'Saved' : 'Draft'),
  ];
}

/** Everything the project is missing. stop = work cannot go on, soon = needed later, optional = the app works without it. */
export function listMissing(state: State, m: Model): Missing[] {
  const out: Missing[] = [], add = (group: string, level: Missing['level'], unit: string, title: string, detail: string, to: Page, act: string, more: Partial<Missing> = {}) => out.push({ group, level, unit, title, detail, to, act, ...more });
  if (!state.stock) add('Files', 'stop', '', 'Stock list', 'Plates and bars cannot be matched without it.', 'files', 'Upload');
  const listed = stockDay(state.stock), age = listed ? daysBetween(m.today, listed) : 0;
  if (age > 30) add('Files', 'soon', '', 'A newer stock list', `The list is ${count(age, 'day')} old. Plates used since then without this app still count as free.`, 'files', 'Upload');
  if (!state.ifc) add('Files', 'stop', '', 'Fabrication file', 'It gives the units, their priority and their documents.', 'files', 'Upload');
  if (!m.loaded.length) add('Files', 'stop', '', 'Unit part list', 'It gives the parts, nests and panels. Add at least one.', 'files', 'Upload');
  if (!state.norms) add('Files', 'optional', '', 'Report format', 'Standard daily norms are used until it is uploaded.', 'files', 'Upload');
  if (!state.prio) add('Files', 'optional', '', 'Priority sheet', 'Nests follow their number order until it is uploaded.', 'files', 'Upload');
  for (const u of m.loaded) {
    if (u.finished) continue; const c = u.matchCount, miss = u.docs.filter(([id]) => !u.gotDoc[id]);
    if (state.stock) for (const s of u.shortages) add('Material', 'stop', u.u, `${s.need} of ${s.key}`, `${s.min}. Nothing free in stock fits.`, 'materials', 'Add stock', { shortage: s });
    if (c.choose) add('Decisions', 'stop', u.u, `${count(c.choose, 'plate')} to choose`, 'The app found something to check, such as a confirmed plate that no longer fits.', 'materials', 'Choose');
    const wrong = u.nests.filter((n) => n.problem), full = u.nests.filter((n) => n.warn && n.match === 'confirmed' && !(u.stages[n.plate ? 'cut' : 'pcut']?.items || []).some((i) => i.id === n.id && i.s));
    if (wrong.length) add('Decisions', 'stop', u.u, `${count(wrong.length, 'issued plate')} to check`, wrong.slice(0, 3).map((n) => `${n.id}: ${n.problem}`).join(' '), 'materials', 'Open');
    if (full.length) add('Decisions', 'soon', u.u, `${count(full.length, 'confirmed match', 'confirmed matches')} to look at`, `${full.slice(0, 4).map((n) => n.id).join(', ')}${full.length > 4 ? ' and more' : ''}. ${full[0].warn}`, 'materials', 'Open');
    if (c.suggested) add('Decisions', 'stop', u.u, `${count(c.suggested, 'match', 'matches')} to confirm`, 'Stores cannot issue a plate until its match is confirmed.', 'materials', 'Confirm');
    if (miss.length || (!u.docs.length && !u.files.length)) add('Drawings', 'soon', u.u, miss.length ? count(miss.length, 'document') : 'Drawings', miss.length ? miss.map((d) => d[1] || d[0]).join(', ') + '.' : 'No drawing has been uploaded for this unit.', 'files', 'Add', { docs: miss });
    if (!state.setup?.extra?.[u.u]) add('Quantities', 'soon', u.u, 'Supports and padeyes', 'They are not in the part list. Enter them, or enter 0 if there are none.', 'schedule', 'Enter');
  }
  if (m.loaded.length && !state.plan) add('Decisions', 'stop', '', 'Saved plan', 'Until it is saved, planned dates move and nothing can be measured against them.', 'schedule', 'Save plan');
  const none = m.units.filter((u) => !u.part);
  if (m.loaded.length && none.length) add('Files', 'soon', '', `Part lists for ${count(none.length, 'unit')}`, `Next by priority: ${none.slice(0, 5).map((u) => u.u).join(', ')}${none.length > 5 ? ' and more' : ''}.`, 'files', 'Upload');
  const order = { stop: 0, soon: 1, optional: 2 }; return out.sort((a, b) => order[a.level] - order[b.level]);
}

const itemWord: Partial<Record<StageId, string>> = { stores: 'nest', blast: 'nest', cut: 'plate nest', pcut: 'profile nest', pproc: 'profile nest', panel: 'panel', sup: 'support lot', pad: 'padeye lot', esup: 'support lot', epad: 'padeye lot', unit: 'unit', paint: 'unit', erect: 'unit' };
export const items = (n: number, s: StageId) => s === 'sub' ? count(n, 'subassembly', 'subassemblies') : count(n, itemWord[s]!);

/** Jobs that can be done at this moment. who = -1 for central planning, otherwise the user. */
export interface Job { who: number; kind: 'files' | 'confirm' | 'choose' | 'plan' | 'hold' | 'start'; unit: string; stage?: StageId; n: number; title: string; detail: string; late: boolean }
export function jobsNow(state: State, m: Model, units: Unit[]): Job[] {
  const out: Job[] = [];
  if (!state.stock || !state.ifc || !m.loaded.length) out.push({ who: -1, kind: 'files', unit: '', n: 1, title: 'Upload the Excel files', detail: 'Stock list, fabrication file and unit part list', late: false });
  for (const u of units) {
    const c = u.matchCount;
    if (c.suggested) out.push({ who: -1, kind: 'confirm', unit: u.u, n: c.suggested, title: `Confirm ${count(c.suggested, 'match', 'matches')}`, detail: 'The app has picked a plate or bar for each nest', late: false });
    if (c.choose) out.push({ who: -1, kind: 'choose', unit: u.u, n: c.choose, title: `Choose ${count(c.choose, 'plate')}`, detail: 'Something about the plate needs a check', late: false });
  }
  if (m.loaded.length && !state.plan) out.push({ who: -1, kind: 'plan', unit: '', n: 1, title: 'Save the plan', detail: 'This fixes the planned dates', late: false });
  for (const u of units) for (const s of STAGES) {
    const x = u.stages[s.id]; if (!x) continue; const who = m.assign[s.id];
    if (x.count.hold) out.push({ who, kind: 'hold', unit: u.u, stage: s.id, n: x.count.hold, title: `Clear ${items(x.count.hold, s.id)} on hold`, detail: x.items.find((i) => i.state === 'hold')!.h || '', late: true });
    if (x.count.ready) out.push({ who, kind: 'start', unit: u.u, stage: s.id, n: x.count.ready, title: `${s.verb} ${items(x.count.ready, s.id)}`, detail: x.late ? `${count(x.late, 'day')} behind the plan` : 'On plan', late: x.late > 0 });
  }
  return out;
}
/** Work that has started, by unit and stage. */
export function runningNow(units: Unit[]) {
  return units.flatMap((u) => STAGES.flatMap((s) => { const run = (u.stages[s.id]?.items || []).filter((i) => i.state === 'run'); return run.length ? [{ unit: u.u, stage: s.id, n: run.length, title: `${items(run.length, s.id)} in ${s.name.toLowerCase()}`, names: run.map((i) => i.label), since: run.map((i) => i.s!).sort()[0] }] : []; }));
}

// ---------- dashboards
export interface StageSummary { id: StageId; units: Unit[]; items: Item[]; count: StageInfo['count']; n: number; qty: number; doneQty: number; share: number; planned: number; norm: number; output: { day: string; q: number; n: number }[]; late: Unit[]; hours: number }
/** One stage over all units. */
export function stageSummary(m: Model, id: StageId, units = m.loaded, daysBack = 14): StageSummary {
  const us = units.filter((u) => u.stages[id]), all = us.flatMap((u) => u.stages[id]!.items), by = (s: Item['state']) => all.filter((i) => i.state === s), sum = (a: Item[]) => a.reduce((t, i) => t + i.q, 0), done = by('done'), qty = sum(all);
  const weight = (u: Unit) => u.stages[id]!.days, days = us.reduce((a, u) => a + weight(u), 0) || 1;
  const output = Array.from({ length: daysBack }, (_, k) => { const day = addDays(m.today, k - daysBack + 1), f = done.filter((i) => dayOfStamp(i.f!) === day); return { day, q: sum(f), n: f.length }; });
  const time = done.filter((i) => i.s && i.f).map((i) => (Date.parse(i.f!) - Date.parse(i.s!)) / 36e5);
  return { id, units: us, items: all, n: all.length, count: { done: done.length, hold: by('hold').length, run: by('run').length, ready: by('ready').length, wait: by('wait').length }, qty, doneQty: sum(done), share: shareDone(all), planned: us.reduce((a, u) => a + plannedShare(u.stages[id]!, m.today) * weight(u), 0) / days, norm: m.norms[id] * Math.max(1, m.bays[id] || 1), output, late: us.filter((u) => { const s = u.stages[id]!; return !s.finished && (s.late > 0 || s.count.hold > 0); }), hours: time.length ? time.reduce((a, b) => a + b, 0) / time.length : 0 };
}
/** One user: their stages, who they wait for, and who waits for them. */
export function userSummary(m: Model, who: number) {
  const stages = STAGES.filter((s) => m.assign[s.id] === who).map((s) => stageSummary(m, s.id)).filter((s) => s.n), waitsFor: Record<number, number> = {}, waitedBy: Record<number, number> = {};
  for (const u of m.loaded) for (const s of STAGES) for (const i of u.stages[s.id]?.items || []) {
    if (i.state !== 'wait') continue; const me = m.assign[s.id], other = i.on ? m.assign[i.on] : -1;
    if (me === who && other !== who) waitsFor[other] = (waitsFor[other] || 0) + 1;
    if (me !== who && other === who) waitedBy[me] = (waitedBy[me] || 0) + 1;
  }
  const total = (k: keyof StageInfo['count']) => stages.reduce((a, s) => a + s.count[k], 0), avg = (k: 'share' | 'planned') => stages.length ? stages.reduce((a, s) => a + s[k], 0) / stages.length : 0;
  return { who, name: m.users[who], stages, n: stages.reduce((a, s) => a + s.n, 0), done: total('done'), hold: total('hold'), run: total('run'), ready: total('ready'), wait: total('wait'), today: stages.reduce((a, s) => a + s.output[s.output.length - 1].n, 0), late: stages.reduce((a, s) => a + s.late.length, 0), share: avg('share'), planned: avg('planned'), waitsFor, waitedBy };
}
export const projectShare = (units: Unit[], key: 'progress' | 'planned') => { const w = units.reduce((a, u) => a + (u.mt || 1), 0) || 1; return units.reduce((a, u) => a + u[key] * (u.mt || 1), 0) / w; };

/** Planned and actual progress for each day. Units count by weight. */
export function progressCurve(m: Model, units = m.loaded): { day: string; planned: number; actual: number | null }[] {
  if (!units.length) return []; let from = m.today, to = m.today;
  for (const u of units) for (const s of Object.values(u.stages)) { for (const d of [s.planned[0], s.started]) if (d && d < from) from = d; for (const d of [s.planned[1], s.finished]) if (d && d > to) to = d; }
  const span = daysBetween(to, from), step = Math.max(1, Math.ceil(span / 80)), days = new Set<string>([m.today, to]); for (let i = 0; i <= span; i += step) days.add(addDays(from, i));
  const W = units.reduce((a, u) => a + (u.mt || 1), 0), parts = units.flatMap((u) => { const st = Object.values(u.stages), D = st.reduce((a, s) => a + s.days, 0) || 1; return st.map((s) => { const plain = s.items.some((i) => !i.q), total = plain ? s.n : s.qty; return { s, w: ((u.mt || 1) / W) * (s.days / D), done: s.items.filter((i) => i.f).map((i) => [dayOfStamp(i.f!), (plain ? 1 : i.q) / total] as const) }; }); });
  return [...days].sort().map((day) => ({ day, planned: parts.reduce((a, p) => a + p.w * plannedShare(p.s, day), 0), actual: day > m.today ? null : parts.reduce((a, p) => a + p.w * p.done.reduce((t, [d, q]) => t + (d <= day ? q : 0), 0), 0) }));
}

export interface Delay { unit: string; stage: StageId; who: number; info: StageInfo; days: number; left: number; why: string }
/** Stages that are late or on hold now, then stages that finished late. */
export function delays(m: Model, units = m.loaded): Delay[] {
  const out: Delay[] = [];
  for (const u of units) for (const s of STAGES) {
    const x = u.stages[s.id]; if (!x || !(x.late || x.count.hold)) continue; const hold = x.items.filter((i) => i.state === 'hold');
    out.push({ unit: u.u, stage: s.id, who: m.assign[s.id], info: x, days: x.late, left: x.n - x.count.done, why: hold.length ? `${hold[0].label}: ${hold[0].h}` : x.finished ? 'Finished after the planned date' : x.why || (x.count.run ? `${x.count.run} in progress, ${x.count.ready} ready to start` : `${x.count.ready} ready, not started`) });
  }
  return out.sort((a, b) => +!!a.info.finished - +!!b.info.finished || b.days - a.days);
}
/** Started and finished items, newest first. */
export const workDone = (m: Model, who: number | 'all', from: string) => m.loaded.flatMap((u) => STAGES.filter((s) => who === 'all' || m.assign[s.id] === who).flatMap((s) => (u.stages[s.id]?.items || []).filter((i) => i.s && (i.state !== 'done' || dayOfStamp(i.f!) >= from)))).sort((a, b) => ((a.f || a.s!) < (b.f || b.s!) ? 1 : -1));
export const statusText = (s: StageInfo) => s.finished ? (s.late ? 'Finished late' : 'Finished') : STATUS[s.status];
export { STAGE };
