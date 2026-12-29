// The rules for counting stock and choosing plates, each with a made-up case.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeXlsx, type Cell } from '../src/core/xlsx.ts';
import { importFile } from '../src/core/import.ts';
import { emptyState, type Nest, type StockList, type PartList, type State, type StockRow, type StoredNest } from '../src/core/types.ts';
import { buildModel } from '../src/core/model.ts';
import { recordWork } from '../src/core/actions.ts';
import { barLine, matchRecord, stockDay } from '../src/core/stock.ts';

const DAY = '2026-03-02';
const row = (o: Partial<StockRow> = {}): StockRow => ({ id: 'r1', line: '1', plate: true, gr: 'S355K2', th: 8, W: 3000, L: 12000, sec: '', q: 5, hold: 0, iss: 0, grin: '0095', loc: '', uom: 'Pieces', pre: 'K08A', from: 1, w: 3, desc: '', ...o });
const bars = (o: Partial<StockRow> = {}) => row({ plate: false, th: 0, W: 0, L: 11800, sec: 'HP160X8', gr: 'S355J2', pre: '', ...o });
const nest = (id: string, o: Partial<StoredNest> = {}): StoredNest => ({ id, plate: true, th: 8, sec: '', gr: 'S355K2', L: 9000, W: 2500, n: 1, m: 9, kg: 1000, parts: [], scrap: false, ...o });
const barNest = (id: string, L: number, m = L / 1000) => nest(id, { plate: false, th: 0, sec: 'HP160X8', gr: 'S355J2', L, W: 0, m });
const part = (unit: string, nests: StoredNest[]): PartList => ({ unit, name: '', rows: 1, kg: 1000, nests, panels: [{ id: 'P1', kg: 1000, n: 1, nests: nests.map((n) => n.id), subs: [] }], subs: [] });
const make = (nests: StoredNest[], rows: StockRow[], date = DAY): State => ({ ...emptyState(), stock: { name: '', date, rows }, units: { 901: part('901', nests) } });
const model = (s: State) => buildModel(s, DAY), nests = (s: State, u = '901') => Object.fromEntries(model(s).byId[u].nests.map((n) => [n.id, n])) as Record<string, Nest>;
const confirm = (s: State) => { for (const u of model(s).loaded) s.match[u.u] = { m: Object.fromEntries(u.nests.filter((n) => n.piece).map((n) => [n.id, matchRecord(n.piece!)])) }; return s; };
const issue = (s: State, id: string, day: string) => { s.progress['901_stores'] = { items: { ...s.progress['901_stores']?.items, [id]: { s: `${day}T06:00:00Z`, f: `${day}T07:00:00Z` } } }; };
const free = (s: State) => { const m = model(s); return m.pieces.filter((p) => !m.usedBy[p.k]).map((p) => p.code); };
const ready = (s: State, id: string) => model(s).byId['901'].stages.stores!.items.find((i) => i.id === id)!.state;
const sheet = (rows: Cell[][]) => writeXlsx([{ name: 'S', widths: [], rows: rows.map((r) => r.map((v) => ({ v }))) }]);
const HEAD = ['Stock Code', 'Material Desc', 'Grade', 'Thick', 'Width', 'Length', 'Order Qty', 'DO Qty', 'MAC Qty', 'UOM'];
const stockFile = (...rows: Cell[][]) => importFile(sheet([HEAD, ...rows]), 's.xlsx').data as StockList;

test('1. a confirmed plate is checked again when the part list changes', () => {
  const s = confirm(make([nest('A')], [row()])); assert.equal(ready(s, 'A'), 'ready'); s.units['901'].nests = [nest('A', { th: 20 })];
  assert.equal(nests(s).A.match, 'short'); assert.match(nests(s).A.note!, /no longer fits/); assert.equal(ready(s, 'A'), 'wait');
  const t = confirm(make([nest('A')], [row()])); issue(t, 'A', DAY); t.units['901'].nests = [nest('A', { th: 20 })]; assert.equal(nests(t).A.match, 'confirmed'); assert.match(nests(t).A.problem!, /already issued/); assert.ok(model(t).missing.some((x) => x.level === 'stop' && /issued plate/.test(x.title)));
});
test('2. a confirmed plate that left the stock list goes back to the planner', () => {
  const s = confirm(make([nest('A')], [row()])); s.stock!.rows = [row({ pre: 'Z08A' })]; const n = nests(s).A; assert.equal(n.match, 'choose'); assert.match(n.note!, /not in the current stock list/); assert.equal(ready(s, 'A'), 'wait');
  const t = confirm(make([nest('A')], [row()])); issue(t, 'A', DAY); t.stock!.rows = []; const x = nests(t).A; assert.equal(x.match, 'confirmed', 'an issued plate has left the store'); assert.equal(x.piece!.L, 12000, 'its size is still known'); assert.equal(x.problem, undefined);
});
test('3. one plate has one user', () => {
  const s = make([nest('A'), nest('B')], [row()]), k = { k: 'K08A001~0095', code: 'K08A001' }; s.match['901'] = { m: { A: k, B: k } }; assert.equal(nests(s).A.match, 'confirmed'); assert.equal(nests(s).B.match, 'choose'); assert.match(nests(s).B.note!, /also confirmed for 901 A/); assert.equal(ready(s, 'B'), 'wait');
  issue(s, 'B', DAY); assert.equal(nests(s).B.match, 'confirmed', 'the issued one keeps it'); assert.equal(nests(s).A.match, 'choose');
});
test('4. the lowest codes count as issued and the highest as not accepted, but reserved plates stay', () => {
  assert.deepEqual(free(make([], [row({ iss: 2, hold: 1 })])), ['K08A003', 'K08A004']);
  const s = make([nest('A')], [row({ iss: 2 })]); s.match['901'] = { m: { A: { k: 'K08A001~0095', code: 'K08A001' } } }; assert.equal(nests(s).A.match, 'confirmed'); assert.deepEqual(free(s), ['K08A004', 'K08A005']);
});
test('5. what was issued here is not taken off twice', () => {
  const s = confirm(make([nest('A')], [row()])); issue(s, 'A', DAY); assert.equal(free(s).length, 4); s.stock!.rows = [row({ iss: 1 })]; assert.equal(free(s).length, 4);
  s.stock!.date = '2026-02-01'; assert.equal(free(s).length, 3, 'an older list cannot include it');
  const b = confirm(make([barNest('A', 9000)], [bars()])); issue(b, 'A', DAY); b.stock!.rows = [bars({ iss: 1 })]; const m = model(b); assert.equal(m.bars[0].q - m.barUse[m.bars[0].k], 4);
  assert.equal(stockDay({ name: '', date: '6 Feb 2026', rows: [] }), '2026-02-06'); assert.equal(stockDay({ name: '', date: '06/02/2026', rows: [] }), '2026-02-06');
});
test('6. only what was delivered counts', () => { const d = stockFile(['K08A001', 'Plate', 'S355K2', 8, 3000, 12000, 10, 0, 0, 'Pieces'], ['K08B001', 'Plate', 'S355K2', 8, 3000, 12000, 10, null, null, 'Pieces'], ['K08C001', 'Plate', 'S355K2', 8, 3000, 12000, 10, 4, 4, 'Pieces']); assert.deepEqual(d.rows.map((r) => r.q), [0, 0, 4]); assert.equal(d.issues!.filter((i) => /not fully delivered/.test(i.t)).length, 3); });
test('7. bars that are not accepted are left out', () => { assert.equal(model(make([], [bars({ q: 10, hold: 6 })])).bars[0].q, 4); assert.ok(stockFile([null, 'Section, Profile : HP160X8', 'S355J2', null, null, 11800, 10, 10, 4, 'Pieces']).issues!.some((i) => /not accepted/.test(i.t))); });
test('8. tubes have a length, and metres become bars', () => {
  const b = barLine({ sec: 'OD550.0X25.0X10000MM', L: 0, uom: 'Meter' }); assert.deepEqual([b.sec, b.L, b.pieces(350)], ['OD550X25', 10000, 35]);
  const s = make([nest('T', { plate: false, th: 0, sec: 'OD550X25', gr: 'S355ML', L: 9000, W: 0, m: 9 }), nest('U', { plate: false, th: 0, sec: 'OD550X25', gr: 'S355ML', L: 10500, W: 0, m: 10.5 })], [bars({ sec: 'OD550.0X25.0X10000MM', L: 0, uom: 'Meter', q: 350, gr: 'S355ML' })]); assert.equal(model(s).bars[0].q, 35); assert.equal(nests(s).T.match, 'suggested'); assert.equal(nests(s).U.match, 'short');
  assert.equal(barLine({ sec: 'HP160X8', L: 11800, uom: 'Pieces' }).pieces(7), 7);
});
test('9. a nest that left the part list gives its plate back, unless it was issued', () => {
  const s = confirm(make([nest('A')], [row({ q: 1 })])); s.units['901'].nests = [nest('B')]; assert.equal(nests(s).B.match, 'suggested'); issue(s, 'A', DAY); assert.equal(nests(s).B.match, 'short'); const t = confirm(make([nest('A')], [row({ q: 1 })])); t.units = { 902: part('902', [nest('C')]) }; assert.equal(nests(t, '902').C.match, 'suggested');
});
test('10. a nearly full plate is not picked without a person', () => {
  const kg = 32.9 * 7.85 * 8, small = row({ W: 2750 }), big = row({ id: 'r2', pre: 'K08B' }); assert.equal(nests(make([nest('A', { kg })], [small, big])).A.piece!.code, 'K08B001');
  const s = make([nest('A', { kg })], [small]); assert.equal(nests(s).A.match, 'choose'); assert.match(nests(s).A.note!, /99\.7%/); s.match['901'] = { m: { A: { k: 'K08A001~0095', code: 'K08A001' } } }; assert.equal(nests(s).A.match, 'confirmed'); assert.match(nests(s).A.warn!, /99\.7%/);
  const told = () => model(s).missing.some((x) => /to look at/.test(x.title)); issue(s, 'A', DAY); assert.ok(told(), 'still told after issue'); s.progress['901_cut'] = { items: { A: { s: `${DAY}T08:00:00Z` } } }; assert.ok(!told());
});
test('11. all parts of a bar nest must lie on one bar', () => { const s = make([barNest('A', 6000, 30)], [bars()]); assert.equal(nests(s).A.match, 'short'); assert.match(nests(s).A.note!, /30\.0 m in total/); assert.equal(nests(make([barNest('A', 6000, 11.8)], [bars()])).A.match, 'suggested'); });
test('12. an earlier pick moves when that covers one more nest', () => {
  const a = nest('N1', { L: 9500, W: 2700 }), b = nest('N2', { L: 9800, W: 2950 }), n = nests(make([a, b], [row({ q: 1, W: 2750 }), row({ id: 'r2', pre: 'K08B', q: 1, L: 10000 })])); assert.equal(n.N1.piece!.code, 'K08A001'); assert.equal(n.N2.piece!.code, 'K08B001');
  const one = nests(make([a, nest('N2', { L: 9500, W: 2700 })], [row({ q: 1 })])); assert.deepEqual([one.N1.match, one.N2.match], ['suggested', 'short'], 'the first nest keeps its plate');
});
test('13. the shortest bar that fits is used', () => { const n = nests(make([barNest('N1', 5000), barNest('N2', 11000)], [bars({ q: 1, L: 12000 }), bars({ id: 'r2', line: '2', q: 1, L: 6000 })])); assert.equal(n.N1.piece!.L, 6000); assert.equal(n.N2.piece!.L, 12000); });
test('14. a large offcut does not go before a small plate', () => {
  const small = nest('A', { L: 2000, W: 1000, kg: 100 }), s = make([small], [row({ q: 1, L: 3000, W: 1500 })]), cut = (L: number, W: number) => ({ o: { id: 'o', code: 'X-C1', from: 'X', th: 8, gr: 'S355K2', L, W, unit: '9', nest: 'z', at: '' } }); s.offcuts = cut(11000, 2900); assert.equal(nests(s).A.piece!.code, 'K08A001'); s.offcuts = cut(3000, 1500); assert.equal(nests(s).A.piece!.code, 'X-C1');
});
test('15. an offcut cannot be larger than what is left, and keeps its GRIN', () => {
  const s = confirm(make([nest('A', { L: 10850, W: 2970, kg: 2180 })], [row()])); issue(s, 'A', DAY); s.progress['901_blast'] = s.progress['901_stores']; s.progress['901_cut'] = { items: { A: { s: `${DAY}T08:00:00Z` } } };
  const cut = (L: number, W: number) => recordWork(s, model(s), { unit: '901', stage: 'cut', ids: ['A'], action: 'finish', offcut: { L, W } }, 'x', `${DAY}T09:00:00Z`, 'id'); assert.throws(() => cut(12000, 3000), /only 1\.3 m²/); assert.equal(cut(3000, 400).offcut!.grin, '0095');
});
test('16. a nest with mixed materials needs a person, and one scrap row does not make a scrap nest', () => {
  const d = importFile(sheet([['Assembly name', 'Part name', 'Part type', 'Thickness', 'Grade', 'Length', 'Width', 'Quantity', 'Weight', 'Nesting name', 'Remarks'], ['U901/B/A', 'a', 'Plate', 8, 'S355K2', 5000, 2000, 1, 600, 'U901-X1', null], ['U901/B/A', 'b', 'Plate', 20, 'S460ML', 5000, 2000, 1, 1500, 'U901-X1', 'cut from scrap'], ['U901/B/A', 'c', 'Plate', 8, 'S355K2', 500, 200, 1, 6, 'U901-X2', 'scrap']]), 'p.xlsx').data as PartList;
  assert.equal(d.nests[0].scrap, false); assert.match(d.nests[0].mixed!, /8 mm S355K2, 20 mm S460ML/); assert.equal(d.nests[1].scrap, true); assert.equal(d.nests[1].mixed, undefined); assert.equal(d.issues!.length, 2); assert.equal(nests(make(d.nests, [row()]))['U901-X1'].match, 'choose');
});
test('17. a shortage names real sizes', () => { const s = model(make([nest('A', { L: 11000, W: 500 }), nest('B', { L: 2000, W: 2900 }), nest('C', { L: 1000, W: 400 })], [])).byId['901'].shortages[0]; assert.equal(s.q, 3); assert.equal(s.min, 'At least 11,000 × 500 or 2,900 × 2,000 mm'); });
test('18. another grade is used only when it was approved, and after the exact one', () => {
  const s = make([nest('A')], [row({ gr: 'S355K2+N' })]); assert.equal(nests(s).A.match, 'short'); s.setup = { grades: { S355K2: 'S355K2+N' } }; assert.equal(nests(s).A.match, 'suggested'); s.stock!.rows.push(row({ id: 'r2', pre: 'K08B' })); assert.equal(nests(s).A.piece!.code, 'K08B001');
  s.stock!.rows.pop(); confirm(s); s.setup = {}; assert.equal(nests(s).A.match, 'short', 'taking the approval back also takes back the match');
});
test('a code in two deliveries keeps back one plate, not both', () => { const n = nests(make([nest('K08A001'), nest('B')], [row({ q: 1 }), row({ id: 'r2', q: 1, grin: '0106' })])); assert.equal(n.K08A001.match, 'choose'); assert.equal(n.B.match, 'suggested'); });
test('a new line number does not lose a confirmed bar', () => { const s = confirm(make([barNest('A', 9000)], [bars({ line: '4' })])); s.stock!.rows = [bars({ line: '5' })]; assert.equal(nests(s).A.match, 'confirmed'); });
test('two lines with the same codes and GRIN are pointed out', () => { const r = ['K08A001', 'Plate', 'S355K2', 8, 3000, 12000, 1, 1, 1, 'Pieces'] as Cell[]; assert.ok(stockFile(r, r).issues!.some((i) => /same stock codes and GRIN/.test(i.t))); });
