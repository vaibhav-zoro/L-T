// Builds everything the screens show from the stored records. Nothing here is saved.
import type { MatchState, Model, StageId, State, Unit } from './types.ts';
import { dayOfStamp } from './dates.ts';
import { STAGES, team } from './stages.ts';
import { listStock, matchStock } from './stock.ts';
import { planUnits } from './plan.ts';
import { checkUnit, listMissing, listShortages } from './insight.ts';

export function buildModel(state: State, today: string): Model {
  const setup = state.setup || {}, base = team(8), norms = Object.fromEntries(STAGES.map((s) => [s.id, s.norm])) as Record<StageId, number>;
  Object.assign(norms, state.norms?.norms, setup.norms);

  const units = listUnits(state), loaded = units.filter((u) => u.part), stock = listStock(state), grades = (gr: string) => (setup.grades?.[gr] || '').split(',').map((g) => g.trim()).filter(Boolean);
  const rank = nestRank(state);
  for (const u of loaded) u.nests = u.part!.nests.map((n) => ({ ...n, grades: grades(n.gr), rank: rank(u.u, n.id, n.parts), match: 'short' as MatchState })).sort((a, b) => a.rank - b.rank || +b.plate - +a.plate || (a.id < b.id ? -1 : 1));
  const { usedBy, barUse } = matchStock(state, loaded, stock);

  const m: Model = {
    today, units, loaded, byId: Object.fromEntries(units.map((u) => [u.u, u])), users: setup.users || base.users, assign: { ...base.assign, ...setup.assign }, norms, bays: setup.bays || {},
    start: setup.start || firstStart(state, today), off: setup.off ?? -1, pieces: stock.pieces, bars: stock.bars, usedBy, barUse, missing: [], planSaved: state.plan?.at || '',
  };
  planUnits(state, m);

  const drawings = Object.values(state.drawings);
  for (const u of units) {
    for (const n of u.nests) u.matchCount[n.match]++;
    u.files = drawings.filter((d) => d.unit === u.u);
    const got = state.recv[u.u]?.d || {}; for (const [id] of u.docs) if (got[id] || u.files.some((f) => f.doc === id)) u.gotDoc[id] = true;
    u.docsIn = Object.keys(u.gotDoc).length;
    u.drawingsOk = u.docs.length ? u.docsIn === u.docs.length : u.files.length > 0;
    u.materialOk = !!u.part && !u.matchCount.short; u.workfront = (u.drawingsOk && u.materialOk) || !!u.started;
    u.shortages = listShortages(u); u.checks = checkUnit(state, u);
  }
  m.missing = listMissing(state, m);
  return m;
}

/** Units from the fabrication file and from part lists, earliest planned date first. */
function listUnits(state: State): Unit[] {
  const dates = state.setup?.dates || {}, rows = new Map<string, Unit>();
  const add = (u: string, date: string, docs: [string, string][], wt: number) => {
    if (rows.has(u)) return; const part = state.units[u];
    rows.set(u, { u, date: dates[u] || date, docs, wt, priority: 0, part, nests: [], mt: part ? part.kg / 1000 : wt || 0, matchCount: { confirmed: 0, suggested: 0, choose: 0, short: 0 }, stages: {}, progress: 0, planned: 0, status: 'none', plannedFinish: '', expected: '', started: '', finished: '', slip: 0, lateStages: 0, files: [], gotDoc: {}, docsIn: 0, drawingsOk: false, materialOk: false, workfront: false, shortages: [], checks: [] });
  };
  for (const x of state.ifc?.units || []) add(x.u, x.date, x.docs, x.wt);
  for (const u in state.units) add(u, '', [], 0);
  const list = [...rows.values()], key = (u: Unit) => u.date || '9999';
  list.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)); list.forEach((u, i) => { u.priority = i + 1; });
  return list;
}

/** Priority of a nest: its own number in the priority sheet, or the best number of the parts on it. */
function nestRank(state: State) {
  const nest: Record<string, number> = {}, part: Record<string, number> = {}, last = 1e9;
  for (const [p, n, x, unit] of state.prio?.rows || []) { if (n) nest[n] = Math.min(p, nest[n] ?? last); else if (x) { const k = `${unit}|${x}`; part[k] = Math.min(p, part[k] ?? last); } }
  return (unit: string, id: string, parts: string[]) => !state.prio ? last : Math.min(nest[id] ?? last, ...parts.map((x) => part[`${unit}|${x}`] ?? part[`|${x}`] ?? last));
}

/** Without a start date, planning begins on the first day work was recorded, or today. */
function firstStart(state: State, today: string) {
  let first = today; for (const p of Object.values(state.progress)) for (const i of Object.values(p.items || {})) if (i?.s && dayOfStamp(i.s) < first) first = dayOfStamp(i.s);
  return first;
}
