// A small made-up project for looking around. It is never saved.
import type { PartList, Progress, StageId, State, StockRow } from './types.ts';
import { emptyState } from './types.ts';
import { addDays, dayOf } from './dates.ts';
import { buildModel } from './model.ts';
import { draftPlan } from './plan.ts';
import { matchRecord } from './stock.ts';

export function exampleState(now = new Date()): State {
  const today = dayOf(now), at = (daysAgo: number, h: number, m = 0) => { const d = new Date(now); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const DOCS = ['Production drawing', 'Profile sketch', 'Nesting drawing', 'Part list', 'Profile list', 'Weld traceability'], ids = Array.from({ length: 12 }, (_, i) => String(101 + i));
  const partList = (u: string, size: number): PartList => {
    const out: PartList = { unit: u, name: `Example part list ${u}.xlsx`, rows: 320, kg: 96000 * size, nests: [], panels: [], subs: [], issues: [] }; let plates = 0, bars = 0;
    for (const [id, mt] of [['DK0/P1', 24], ['DK0/P2', 21], ['DK1/P1', 19], ['DK1/P2', 12], ['BHD1', 5], ['BHD2', 6], ['BHD3', 5], ['BHD4', 4]] as const) {
      const wall = id[0] === 'B', nests: string[] = [], subs: string[] = [];
      for (let i = 0; i < (wall ? 1 : 3); i++) { const th = [8, 12, 16][i], n = `U${u}-${String(th).padStart(2, '0')}-S355K2-${String(++plates).padStart(3, '0')}`; nests.push(n); out.nests.push({ id: n, plate: true, th, sec: '', gr: 'S355K2', L: 9000, W: 2400, n: 6 + i, m: 9, kg: th * 120, parts: [], scrap: false }); }
      for (let i = 0; i < (wall ? 1 : 2); i++) { const n = `U${u}-HP160x8-${String(++bars).padStart(3, '0')}`; nests.push(n); out.nests.push({ id: n, plate: false, th: 0, sec: 'HP160X8', gr: 'S355J2', L: 11000, W: 0, n: 3, m: 11, kg: 140, parts: [], scrap: false }); }
      if (!wall) { subs.push(`${id}/TG/T1`); out.subs.push({ id: subs[0], kg: 1200, n: 4, nests: [nests[1]] }); }
      out.panels.push({ id, kg: mt * 1000 * size, n: 40, nests, subs });
    }
    return out;
  };
  const plates = (id: number, th: number, q: number): StockRow => ({ id: `r${id}`, line: String(id), plate: true, gr: 'S355K2', th, W: 3000, L: 12000, sec: '', q, hold: 0, iss: 0, grin: '0001', loc: 'Yard 1, Bay 4', uom: '', pre: `K${String(th).padStart(2, '0')}A`, from: 1, w: 3, desc: '' });
  const s: State = {
    ...emptyState(), units: { 101: partList('101', 1), 102: partList('102', 0.9) },
    setup: { start: addDays(today, -9), extra: { 101: { sup: 0, pad: false }, 102: { sup: 0, pad: false } } },
    norms: { name: 'Example', norms: { cut: 120, blast: 280, pcut: 0.026, pproc: 0.05, sub: 1.5, panel: 0.15, unit: 0.2 }, issues: [] },
    ifc: { name: 'Example fabrication file.xlsx', issues: [], units: ids.map((u, i) => ({ u, date: addDays(today, i * 4 - 6), wt: 0, docs: DOCS.map((t, j) => [`EX-U${u}-S0${j + 1}`, t]) })) },
    stock: { name: 'Example stock list.xlsx', date: '', issues: [], rows: [plates(1, 8, 24), plates(2, 12, 16), plates(3, 16, 5), { ...plates(4, 0, 18), plate: false, gr: 'S355J2', W: 0, sec: 'HP160X8', grin: '0002', loc: 'Yard 1, Bay 9', pre: '' }] },
  };
  s.recv = { 101: { d: Object.fromEntries(DOCS.map((_, j) => [`EX-U101-S0${j + 1}`, today])) }, 102: { d: Object.fromEntries(DOCS.slice(0, 4).map((_, j) => [`EX-U102-S0${j + 1}`, today])) } };
  const match: State['match'][string]['m'] = {}; for (const n of buildModel(s, today).byId['101'].nests) if (n.piece) match[n.id] = matchRecord(n.piece); s.match['101'] = { m: match };
  const m = buildModel(s, today); s.plan = { at: at(9, 10), u: draftPlan(m) };
  const record = (stage: StageId, list: string[], make: (i: number) => Progress | null) => { const items: Record<string, Progress> = {}; list.forEach((id, i) => { const p = make(i); if (p) items[id] = { by: m.users[m.assign[stage]], ...p }; }); s.progress[`101_${stage}`] = { items }; };
  const panels = s.units['101'].panels, order = ['BHD1', 'BHD2', 'DK0/P1', 'BHD3', 'DK0/P2', 'BHD4', 'DK1/P1', 'DK1/P2'], nests = order.flatMap((id) => panels.find((p) => p.id === id)!.nests).filter((n) => match[n]), pl = nests.filter((n) => !n.includes('HP')), pr = nests.filter((n) => n.includes('HP'));
  const each = (n: number, per: number, first: number, from: number, to: number) => (i: number): Progress | null => i < n ? { s: at(first - Math.floor(i / per), from), f: at(first - Math.floor(i / per), to) } : null;
  record('stores', nests, each(25, 7, 9, 8, 10));
  record('blast', nests, (i) => each(21, 5, 8, 9, 15)(i) || (i < 23 ? { s: at(1, 9) } : null));
  record('cut', pl, (i) => each(9, 2, 6, 8, 14)(i) || (i === 9 ? { s: at(1, 9), h: 'Torch head damaged' } : i === 10 ? { s: at(1, 14) } : null));
  record('pcut', pr, each(7, 2, 6, 8, 12)); record('pproc', pr, each(6, 2, 5, 13, 17)); record('sub', ['DK0/P1/TG/T1'], each(1, 1, 2, 9, 16));
  record('panel', ['BHD1', 'BHD2'], (i) => i ? { s: at(1, 10) } : { s: at(3, 9), f: at(1, 16) });
  s.log[`${today}_example`] = { e: { a: { t: at(9, 10), w: 'Central planning', x: 'Saved the plan' }, b: { t: at(1, 16), w: 'Panel fabrication', x: 'Finished BHD1 in panel fabrication, unit 101' } } };
  return s;
}
