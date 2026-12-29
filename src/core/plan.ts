// Planned dates, expected dates, progress and status of every stage.
import type { Item, ItemState, Model, StageId, StageInfo, State, Status, Unit } from './types.ts';
import { dayOfStamp, daysBetween, workCalendar } from './dates.ts';
import { STAGES } from './stages.ts';
import { buildItems } from './work.ts';

const sum = (a: Item[]) => a.reduce((t, i) => t + i.q, 0);
/** Share of a stage that is finished: by quantity, or by number of items when some have no quantity. */
export function shareDone(items: Item[]) { const done = items.filter((i) => i.state === 'done'); return !items.length ? 0 : items.some((i) => !i.q) ? done.length / items.length : sum(done) / sum(items); }
/** Share of a stage that should be finished at the end of a day, spread evenly over its planned days. */
export const plannedShare = (s: StageInfo, day: string) => day < s.planned[0] ? 0 : day >= s.planned[1] ? 1 : (daysBetween(day, s.planned[0]) + 1) / (daysBetween(s.planned[1], s.planned[0]) + 1);

/** Queues for the bays of each stage. The next job takes the bay that is free first. */
function bayQueue(bays: Model['bays']) {
  const free: Partial<Record<StageId, number[]>> = {};
  return (stage: StageId, earliest: number, days: number) => {
    const slots = (free[stage] ||= Array(Math.max(1, Math.floor(bays[stage] || 1))).fill(0)), i = slots.indexOf(Math.min(...slots)), from = Math.max(earliest, slots[i]);
    slots[i] = from + days; return [from, from + days] as const;
  };
}

/**
 * Units go in priority order. A stage starts when the stages before it are finished and a bay is free.
 * It lasts quantity / norm working days, or one day where the format gives no norm.
 */
export function planUnits(state: State, m: Model) {
  const cal = workCalendar(m.start, m.off), planBay = bayQueue(m.bays), liveBay = bayQueue(m.bays), now = m.today < cal.date(0) ? 0 : cal.index(m.today), e = 1e-6;
  const firstDay = (from: number) => cal.date(Math.floor(from + e)), lastDay = (from: number, to: number) => cal.date(Math.max(Math.floor(from + e), Math.ceil(to - e) - 1));
  for (const u of m.loaded) {
    const items = buildItems(state, u), planEnd: Partial<Record<StageId, number>> = {}, liveEnd: Partial<Record<StageId, number>> = {};
    for (const s of STAGES) {
      const list = items[s.id], after = (end: typeof planEnd) => Math.max(0, ...s.after.map((p) => end[p] || 0));
      if (!list) { planEnd[s.id] = after(planEnd); liveEnd[s.id] = after(liveEnd); continue; }
      const qty = sum(list), norm = m.norms[s.id], days = norm > 0 ? qty / norm : 1, share = shareDone(list);
      const [a, b] = planBay(s.id, after(planEnd), days); planEnd[s.id] = b;
      const draft: [string, string] = [firstDay(a), lastDay(a, b)], saved = state.plan?.u?.[u.u]?.[s.id], planned = saved || draft;
      const count: Record<ItemState, number> = { done: 0, hold: 0, run: 0, ready: 0, wait: 0 }; for (const i of list) count[i.state]++;
      const starts = list.flatMap((i) => i.s || []).sort(), ends = list.flatMap((i) => i.f || []).sort();
      const started = starts.length ? dayOfStamp(starts[0]) : '', finished = count.done === list.length ? dayOfStamp(ends[ends.length - 1]) : '';
      // expected: the work that is left, at the norm, from today
      let expected = finished;
      if (finished) liveEnd[s.id] = finished < cal.date(0) ? 0 : cal.index(finished) + 1;
      else { const [f, t] = liveBay(s.id, Math.max(now, after(liveEnd)), days * (1 - share)); liveEnd[s.id] = t; expected = lastDay(f, t); }
      const late = finished ? Math.max(0, daysBetween(finished, planned[1])) : m.today > planned[1] ? daysBetween(m.today, planned[1]) : !started && m.today > planned[0] ? daysBetween(m.today, planned[0]) : 0;
      const status: Status = finished ? 'done' : count.hold ? 'hold' : late ? 'late' : started ? 'run' : count.ready ? 'ready' : 'wait';
      u.stages[s.id] = { items: list, n: list.length, count, qty, share, days, draft, planned, saved: !!saved, started, finished, expected, late, status, why: finished || count.ready || count.run ? '' : list.find((i) => i.why)?.why || '' };
    }
    sumUnit(u, m.today);
  }
}

/** A unit's progress is the average of its stages, each counted by its planned working days. */
function sumUnit(u: Unit, today: string) {
  const st = Object.values(u.stages), days = st.reduce((a, s) => a + s.days, 0) || 1, last = u.stages.erect!;
  u.progress = st.every((s) => s.finished) ? 1 : st.reduce((a, s) => a + s.share * s.days, 0) / days;
  u.planned = st.reduce((a, s) => a + plannedShare(s, today) * s.days, 0) / days;
  u.plannedFinish = last.planned[1]; u.expected = last.expected; u.finished = last.finished; u.started = st.map((s) => s.started).filter(Boolean).sort()[0] || '';
  u.slip = Math.max(0, daysBetween(u.expected, u.plannedFinish)); u.lateStages = st.filter((s) => !s.finished && (s.late || s.count.hold)).length;
  const any = (x: Status) => st.some((s) => s.status === x);
  u.status = u.finished ? 'done' : any('hold') ? 'hold' : any('late') ? 'late' : u.started ? 'run' : any('ready') ? 'ready' : 'wait';
}

/** The dates to keep when the planner saves the plan. */
export const draftPlan = (m: Model) => Object.fromEntries(m.loaded.map((u) => [u.u, Object.fromEntries(Object.entries(u.stages).map(([id, s]) => [id, s.draft]))]));
/** The unit and stage that hold back the most waiting work. */
export function bottleneck(units: Unit[]) {
  const held: Partial<Record<StageId, number>> = {};
  for (const u of units) for (const s of Object.values(u.stages)) for (const i of s.items) if (i.state === 'wait' && i.on) held[i.on] = (held[i.on] || 0) + 1;
  const top = Object.entries(held).sort((a, b) => b[1] - a[1])[0]; return top ? { stage: top[0] as StageId, n: top[1] } : null;
}
