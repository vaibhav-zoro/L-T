// Report tables. The same tables are shown on screen and written to Excel.
import type { Model, StageId, Unit } from './types.ts';
import { dayOfStamp } from './dates.ts';
import { count, delays, stageSummary, statusText, workDone } from './insight.ts';
import { STAGE, STAGES, STATUS } from './stages.ts';
import { writeXlsx, type OutCell, type OutSheet } from './xlsx.ts';

export interface Column { t: string; w: number; as?: 'date' | 'time' | 'percent' | 'number' }
export interface Table { name: string; cols: Column[]; rows: (string | number | null | undefined)[][] }
export type ReportId = 'unit' | 'units' | 'work' | 'delays' | 'missing';
export const REPORTS: { id: ReportId; name: string; text: string }[] = [
  { id: 'unit', name: 'Stages of a unit', text: 'Planned and actual dates of every stage, in the proposed report format.' },
  { id: 'units', name: 'All units', text: 'Weight, drawings, material, workfront and completion of every unit.' },
  { id: 'work', name: 'Work by user', text: 'What each user finished in a period, against the norm.' },
  { id: 'delays', name: 'Delays and holds', text: 'Every late or held stage with the reason.' },
  { id: 'missing', name: 'Missing items', text: 'Files, material, drawings and decisions still needed.' },
];
const c = (t: string, w: number, as?: Column['as']): Column => ({ t, w, as }), r1 = (n: number) => Math.round(n * 10) / 10;
const normText = (m: Model, id: StageId) => m.norms[id] > 0 ? `${m.norms[id].toLocaleString('en-US')} ${STAGE[id].unit === 'units' ? 'Nos.' : STAGE[id].unit}` : STAGE[id].unit === 'lots' ? 'LS 1 No.' : '';

export function stageTable(m: Model, u: Unit): Table {
  return { name: `Unit ${u.u}`, cols: [c('Sr. No.', 8), c('Norm per day', 14), c('Stage', 28), c('Planned start', 14, 'date'), c('Planned finish', 14, 'date'), c('Actual start', 14, 'date'), c('Actual finish', 14, 'date'), c('Remarks', 60)], rows: STAGES.map((s) => {
    const x = u.stages[s.id]; if (!x) return [s.no, normText(m, s.id), s.name, '', '', '', '', 'No quantity entered'];
    const holds = x.items.filter((i) => i.state === 'hold').slice(0, 2).map((i) => `${i.label}: ${i.h}`), notes = x.items.filter((i) => i.r).slice(-2).map((i) => i.r!);
    return [s.no, normText(m, s.id), s.name, x.planned[0], x.planned[1], x.started, x.finished, [statusText(x) + (x.late ? ` by ${count(x.late, 'day')}` : ''), `${x.count.done} of ${x.n} ${s.done}`, ...holds, ...notes, ...(x.late && x.why ? [x.why] : [])].join('. ')];
  }) };
}
export const issueList = (u: Unit) => u.nests.map((n, i) => ({ code: n.match === 'confirmed' && n.piece ? n.piece.code + (n.piece.grin && n.plate ? ` (${n.piece.grin})` : '') : 'Not confirmed', nest: n.id, order: i + 1 }));
export function unitsTable(m: Model): Table {
  let front = 0, done = 0;
  return { name: 'All units', cols: [c('Priority', 9, 'number'), c('Unit No', 10), c('Planned Date', 14, 'date'), c('Total Weight (MT)', 12, 'number'), c('Drawing Availability', 14), c('Material Availability', 18), c('Workfront Availability (X)', 14, 'number'), c('Cumm. Workfront Availability (X-Y)', 16, 'number'), c('Completed', 12, 'number'), c('Cumm. Completed (Y)', 13, 'number'), c('Planned finish', 14, 'date'), c('Expected finish', 14, 'date'), c('Status', 16), c('Progress', 10, 'percent')], rows: m.units.map((u) => {
    const mt = r1(u.mt); if (u.workfront) front += mt; if (u.finished) done += mt;
    return [u.priority, u.u, u.date, mt, u.docs.length ? `${u.docsIn} of ${u.docs.length}` : u.files.length ? 'Yes' : 'No', !u.part ? 'No part list' : u.matchCount.short ? `${u.matchCount.short} nests short` : 'Yes', u.workfront ? mt : 0, r1(front - done), u.finished ? mt : 0, r1(done), u.plannedFinish, u.expected, u.status === 'none' ? 'No part list' : STATUS[u.status], u.progress];
  }) };
}
export function workTables(m: Model, who: number | 'all', from: string): [Table, Table] {
  const stages = STAGES.filter((s) => who === 'all' || m.assign[s.id] === who).map((s) => stageSummary(m, s.id)).filter((s) => s.n), hours = (a: string, b: string) => r1((Date.parse(b) - Date.parse(a)) / 36e5);
  return [
    { name: 'Output by stage', cols: [c('Stage', 28), c('User', 26), c('Items finished', 11, 'number'), c('Quantity finished', 12, 'number'), c('Measure', 9), c('Norm a day', 11, 'number'), c('Total done', 11, 'number'), c('Total to do', 11, 'number'), c('Done', 9, 'percent'), c('Planned by today', 11, 'percent'), c('In progress', 10, 'number'), c('On hold', 9, 'number')], rows: stages.map((s) => { const f = s.items.filter((i) => i.state === 'done' && dayOfStamp(i.f!) >= from); return [`${STAGE[s.id].no} ${STAGE[s.id].name}`, m.users[m.assign[s.id]], f.length, f.reduce((a, i) => a + i.q, 0), STAGE[s.id].unit, s.norm || null, s.doneQty, s.qty, s.share, s.planned, s.count.run, s.count.hold]; }) },
    { name: 'Items', cols: [c('Item', 28), c('Unit', 9), c('Stage', 26), c('Updated by', 24), c('Started', 18, 'time'), c('Finished', 18, 'time'), c('Hours', 8, 'number'), c('Quantity', 10, 'number'), c('Measure', 9), c('Status', 13), c('Remarks', 50)], rows: workDone(m, who, from).map((i) => [i.label, i.unit, STAGE[i.stage].name, i.by || m.users[m.assign[i.stage]], i.s, i.f, i.s && i.f ? hours(i.s, i.f) : null, i.q || null, STAGE[i.stage].unit, STATUS[i.state], [i.h, i.r].filter(Boolean).join('. ')]) },
  ];
}
export const delaysTable = (m: Model): Table => ({ name: 'Delays and holds', cols: [c('Unit', 10), c('Stage', 26), c('User', 26), c('Status', 15), c('Days late', 9, 'number'), c('Items left', 9, 'number'), c('Planned finish', 14, 'date'), c('Expected or actual finish', 16, 'date'), c('Reason', 60)], rows: delays(m).map((d) => [d.unit, STAGE[d.stage].name, m.users[d.who], statusText(d.info), d.days, d.left, d.info.planned[1], d.info.expected, d.why]) });
export const missingTable = (m: Model): Table => ({ name: 'Missing items', cols: [c('Missing', 38), c('Unit', 10), c('Type', 13), c('Effect', 14), c('Details', 70)], rows: m.missing.map((x) => [x.title, x.unit || 'All', x.group, { stop: 'Stops work', soon: 'Needed soon', optional: 'Optional' }[x.level], x.detail]) });
const readyTable = (m: Model): Table => ({ name: 'Unit readiness', cols: [c('Unit', 10), c('Priority', 9, 'number'), ...(m.units[0]?.checks || []).map((k) => c(k.name, 28))], rows: m.units.map((u) => [u.u, u.priority, ...u.checks.map((k) => k.text)]) });

// ---------- Excel
const day = (s: string) => new Date(s + 'T00:00:00Z'), stamp = (s: string) => { const d = new Date(s); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes())); };
function sheet(t: Table): OutSheet {
  return { name: t.name, widths: t.cols.map((k) => k.w), freeze: 3, filter: true, rows: [[{ v: t.name, look: 'title' }], [], t.cols.map((k): OutCell => ({ v: k.t, look: 'head' })), ...t.rows.map((r) => r.map((v, i): OutCell => { const as = t.cols[i].as; return v == null || v === '' ? { v: null } : { v: as === 'date' ? day(String(v)) : as === 'time' ? stamp(String(v)) : v, fmt: as }; }))] };
}
/** The proposed report format: every stage of a unit, with the plates to issue under Stores. */
function formatSheet(m: Model, units: Unit[]): OutSheet {
  const rows: OutCell[][] = [[{ v: 'Proposed Format of Report - 1', look: 'title' }], [], ['Sr. No.', 'Productivity Norms (per day)', 'Unit No', 'Instruction', 'Planned start date', 'Planned Finish date', 'Actual start date', 'Actual Finish date', 'Remarks'].map((v): OutCell => ({ v, look: 'head' }))], pad = (r: OutCell[], look?: OutCell['look']) => Array.from({ length: 9 }, (_, i): OutCell => ({ ...(r[i] || { v: null }), ...(look ? { look } : {}) }));
  units.forEach((u, k) => {
    rows.push(pad([{ v: k + 1 }, { v: null }, { v: u.u }], 'band'));
    for (const r of stageTable(m, u).rows) {
      const stores = r[2] === STAGE.stores.name; rows.push(pad([{ v: r[0] }, { v: r[1] }, { v: r[2] }, { v: stores ? 'Kindly issue following plates' : null }, ...r.slice(3, 7).map((d): OutCell => ({ v: d ? day(String(d)) : null, fmt: 'date' })), { v: r[7] }], stores ? 'bold' : undefined));
      if (stores) { rows.push(pad([{ v: null }, { v: null }, { v: 'Stock Code / Nest Name' }, { v: 'Sequence' }], 'bold')); for (const p of issueList(u)) rows.push(pad([{ v: null }, { v: null }, { v: `${p.code} / ${p.nest}` }, { v: p.order }])); }
    }
  });
  return { name: 'Report 1', widths: [8, 22, 40, 30, 16, 16, 16, 16, 60], freeze: 3, rows };
}
export function reportFile(m: Model, id: ReportId | 'all', o: { units: Unit[]; who: number | 'all'; from: string }): Uint8Array {
  const all = id === 'all', out: OutSheet[] = [];
  if (id === 'unit' || all) out.push(formatSheet(m, o.units));
  if (id === 'units' || all) out.push(sheet(unitsTable(m)));
  if (id === 'work' || all) out.push(...workTables(m, all ? 'all' : o.who, all ? '' : o.from).map(sheet));
  if (id === 'delays' || all) out.push(sheet(delaysTable(m)));
  if (id === 'missing' || all) out.push(sheet(missingTable(m)), sheet(readyTable(m)));
  return writeXlsx(out);
}
export const priorityTemplate = (u?: Unit) => writeXlsx([{ name: 'Priority', widths: [10, 10, 30, 8], rows: [['Priority', 'Unit No', 'Nesting Name', 'Parts'].map((v): OutCell => ({ v, look: 'head' })), ...(u?.nests || []).map((n) => [{ v: null }, { v: u!.u }, { v: n.id }, { v: n.n }])] }]);
