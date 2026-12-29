// Rules of the app, checked with made-up files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeXlsx, readXlsx, type Cell } from '../src/core/xlsx.ts';
import { importFile } from '../src/core/import.ts';
import { emptyState, type State } from '../src/core/types.ts';
import { buildModel } from '../src/core/model.ts';
import { draftPlan } from '../src/core/plan.ts';
import { merge, recordWork, type WorkRequest } from '../src/core/actions.ts';
import { progressKey } from '../src/core/work.ts';
import { reportFile } from '../src/core/reports.ts';
import { exampleState } from '../src/core/example.ts';
import { STAGES, team } from '../src/core/stages.ts';

const DAY = '2026-03-02', file = (rows: Cell[][]) => writeXlsx([{ name: 'Sheet1', widths: [], rows: rows.map((r) => r.map((v) => ({ v }))) }]);
const partList = (nests: [string, number, string][]) => file([['Assembly name', 'Part name', 'Part type', 'Thickness', 'Grade', 'Length', 'Width', 'Quantity', 'Weight', 'Nesting name'], ...nests.map(([n, th, a], i): Cell[] => [a, `P${i}`, 'Plate', th, 'S355K2', 5000, 2000, 1, 80 * th, n])]);
const stock = (rows: [string, number, number, string][]) => file([['Stock Code', 'Material Desc', 'Grade', 'Thick', 'Width', 'Length', 'Qty', 'GRIN'], ...rows.map(([c, th, q, g]): Cell[] => [c, 'Plate', 'S355K2', th, 3000, 12000, q, g])]);
const NESTS: [string, number, string][] = [['U901-08-001', 8, 'U901/DK0/P1/A'], ['U901-08-002', 8, 'U901/DK0/P1/TG/T1'], ['U901-10-001', 10, 'U901/BHD1/A']];
function load(nests = NESTS, rows: [string, number, number, string][] = [['K08A001 To K08A005', 8, 5, 'G/1'], ['K10A001 To K10A002', 10, 2, 'G/1']]): State {
  const s = emptyState(), p = importFile(partList(nests), 'parts.xlsx'), k = importFile(stock(rows), 'stock.xlsx'); assert.equal(p.kind, 'units'); assert.equal(k.kind, 'stock');
  s.units['901'] = p.data as State['units'][string]; s.stock = k.data as State['stock']; s.setup = { start: DAY }; return s;
}
const confirm = (s: State) => { s.match['901'] = { m: Object.fromEntries(buildModel(s, DAY).byId['901'].nests.map((n) => [n.id, { k: n.piece!.k, code: n.piece!.code }])) }; return s; };
let clock = 0; const act = (s: State, stage: WorkRequest['stage'], ids: string[], action: WorkRequest['action'], more: Partial<WorkRequest> = {}) => { const r = recordWork(s, buildModel(s, DAY), { unit: '901', stage, ids, action, ...more }, 'Tester', new Date(2026, 2, 2, 8, clock++).toISOString(), 'x' + clock), k = progressKey('901', stage); s.progress[k] = merge(s.progress[k], { items: r.items }); if (r.offcut) s.offcuts[r.offcut.id] = r.offcut; return r; };
const both = (s: State, stage: WorkRequest['stage'], ids: string[]) => { act(s, stage, ids, 'start'); act(s, stage, ids, 'finish'); };

test('Excel files can be written and read back', () => { const g = readXlsx(file([['A & B', 1.5], [null, 'x']]))[0].rows; assert.equal(g[1][1], 'A & B'); assert.equal(g[1][2], 1.5); assert.equal(g[2][2], 'x'); });
test('a part list gives nests, panels and subassemblies', () => { const u = load().units['901']; assert.deepEqual(u.nests.map((n) => n.id), NESTS.map((n) => n[0])); assert.deepEqual(u.panels.map((p) => p.id), ['DK0/P1', 'BHD1']); assert.equal(u.subs.length, 1); });
test('an unknown file is refused with a clear sentence', () => { assert.throws(() => importFile(file([['Hello', 'World']]), 'x.xlsx'), /not recognised/); assert.throws(() => importFile(new Uint8Array([1, 2]), 'x.xlsx'), /could not be opened/); });
test('each nest gets its own plate of the right thickness', () => { const n = buildModel(load(), DAY).byId['901'].nests; assert.deepEqual(n.map((x) => x.match), ['suggested', 'suggested', 'suggested']); assert.equal(new Set(n.map((x) => x.piece!.k)).size, 3); assert.ok(n.every((x) => x.piece!.th === x.th)); });
test('a nest without stock is short', () => { const m = buildModel(load(NESTS, [['K08A001', 8, 1, 'G/1']]), DAY), u = m.byId['901']; assert.equal(u.matchCount.short, 2); assert.ok(m.missing.some((x) => x.level === 'stop' && x.group === 'Material')); });
test('a nest named after a stock code gets that plate', () => { const n = buildModel(load([['K08A0004', 8, 'U901/BHD1/A']]), DAY).byId['901'].nests[0]; assert.equal(n.match, 'suggested'); assert.equal(n.piece!.code, 'K08A004'); });
test('a stock code in two deliveries needs a choice', () => { const n = buildModel(load([['K08A001', 8, 'U901/BHD1/A']], [['K08A001', 8, 1, 'G/1'], ['K08A001', 8, 1, 'G/2']]), DAY).byId['901'].nests[0]; assert.equal(n.match, 'choose'); assert.equal(n.options!.length, 2); });
test('work moves from stage to stage only in order', () => {
  const s = confirm(load()), ids = NESTS.map((n) => n[0]); assert.throws(() => act(s, 'blast', ids, 'start'), /cannot start yet/);
  both(s, 'stores', ids); both(s, 'blast', ids); both(s, 'cut', ['U901-10-001']); let u = buildModel(s, DAY).byId['901']; const state = (id: string) => u.stages.panel!.items.find((i) => i.id === id)!.state;
  assert.equal(state('BHD1'), 'ready'); assert.equal(state('DK0/P1'), 'wait'); both(s, 'cut', ids.slice(0, 2)); u = buildModel(s, DAY).byId['901']; assert.equal(state('DK0/P1'), 'wait', 'the subassembly is still open');
  both(s, 'sub', u.stages.sub!.items.map((i) => i.id)); both(s, 'panel', ['BHD1', 'DK0/P1']); for (const x of ['unit', 'paint', 'erect'] as const) both(s, x, buildModel(s, DAY).byId['901'].stages[x]!.items.map((i) => i.id));
  u = buildModel(s, DAY).byId['901']; assert.equal(u.status, 'done'); assert.equal(u.progress, 1); assert.equal(u.finished, DAY);
});
test('a hold needs a reason, and finished work with later work cannot be undone', () => { const s = confirm(load()), id = 'U901-10-001'; act(s, 'stores', [id], 'start'); assert.throws(() => act(s, 'stores', [id], 'hold'), /reason/); act(s, 'stores', [id], 'hold', { note: 'Crane' }); act(s, 'stores', [id], 'resume'); act(s, 'stores', [id], 'finish'); act(s, 'blast', [id], 'start'); assert.throws(() => act(s, 'stores', [id], 'undo'), /later work/); });
test('an offcut must fit the plate and is offered again', () => {
  const s = confirm(load()), id = 'U901-10-001'; both(s, 'stores', [id]); both(s, 'blast', [id]); act(s, 'cut', [id], 'start'); assert.throws(() => act(s, 'cut', [id], 'finish', { offcut: { L: 20000, W: 100 } }), /larger/);
  const r = act(s, 'cut', [id], 'finish', { offcut: { L: 6000, W: 2900 } }); assert.match(r.offcut!.code, /-C1$/); s.units['902'] = { ...s.units['901'], unit: '902', nests: [{ ...s.units['901'].nests[2], id: 'U902-10-001' }], panels: [], subs: [] }; assert.equal(buildModel(s, DAY).byId['902'].nests[0].piece!.code, r.offcut!.code);
});
test('a stage lasts its quantity divided by the norm, and more bays make it shorter', () => { const s = load(); s.setup!.norms = { panel: 0.1 }; const one = buildModel(s, DAY).byId['901']; assert.equal(Math.round(one.stages.panel!.days), 10); assert.ok(one.stages.panel!.planned[0] >= one.stages.cut!.planned[1]); });
test('a saved plan stays fixed when the norms change', () => { const s = load(); s.plan = { at: '', u: draftPlan(buildModel(s, DAY)) }; const before = buildModel(s, DAY).byId['901'].plannedFinish; s.setup!.norms = { erect: 0.01 }; const u = buildModel(s, DAY).byId['901']; assert.equal(u.plannedFinish, before); assert.ok(u.expected > before); assert.ok(u.slip > 0); });
test('every stage has a user for each team size', () => { for (const n of [6, 7, 8]) { const t = team(n); assert.equal(t.users.length, n); for (const s of STAGES) assert.ok(t.assign[s.id] < n); assert.equal(new Set(Object.values(t.assign)).size, n); } });
test('the example works and every report can be written', () => { const s = exampleState(new Date(2026, 2, 2, 12)), m = buildModel(s, DAY); assert.equal(m.loaded.length, 2); assert.ok(m.loaded[0].progress > 0); const f = readXlsx(reportFile(m, 'all', { units: m.loaded, who: 'all', from: '' })); assert.ok(f.length >= 6); });
