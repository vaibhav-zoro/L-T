// Recognises each Excel file by its headings and turns it into a record.
import type { Issue, NormList, Panel, PartList, PriorityList, StageId, StockList, StockRow, StoredNest, Subassembly, UnitList } from './types.ts';
import { barLine } from './stock.ts';
import { readXlsx, type Cell, type Sheet } from './xlsx.ts';

type Imported =
  | { kind: 'units'; id: string; data: PartList; text: string }
  | { kind: 'stock'; data: StockList; text: string } | { kind: 'ifc'; data: UnitList; text: string }
  | { kind: 'prio'; data: PriorityList; text: string } | { kind: 'norms'; data: NormList; text: string };
type Row = Cell[]; type Cols = Record<string, number>;

const key = (v: Cell | undefined) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const num = (v: Cell | undefined) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const str = (v: Cell | undefined) => v instanceof Date ? isoDay(v) : String(v ?? '');
const two = (n: number | string) => String(n).padStart(2, '0');
const isoDay = (v: Cell | undefined) => {
  if (v instanceof Date) return Number.isNaN(+v) ? '' : `${v.getUTCFullYear()}-${two(v.getUTCMonth() + 1)}-${two(v.getUTCDate())}`;
  const s = String(v ?? ''), a = s.match(/^(\d{4})-(\d\d)-(\d\d)/); if (a) return a[0];
  const b = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/); return b ? `${b[3]}-${two(b[2])}-${two(b[1])}` : '';
};
export const cleanGrade = (v: Cell | undefined) => { const s = String(v ?? '').toUpperCase().replace(/\s/g, ''); return /^\d{3}/.test(s) ? 'S' + s : s; };
export const cleanSection = (v: Cell | undefined) => String(v ?? '').toUpperCase().replace(/\s/g, '').replace(/[*×]/g, 'X').replace(/[^A-Z0-9X.]/g, '');
export const unitNo = (v: Cell | undefined) => String(v ?? '').match(/(?:unit|u)?\s*-?\s*(\d{3,5}[A-Z]?)/i)?.[1].toUpperCase() || '';

/** Finds the row that holds all the needed headings. Each heading can be written in several ways. */
function headings(rows: Row[], wanted: Record<string, string[]>, needed: string[]): { row: number; col: Cols } | null {
  for (let r = 1; r < Math.min(rows.length, 40); r++) {
    if (!rows[r]) continue; const col: Cols = {}, keys = Array.from(rows[r], key);
    for (const n in wanted) for (const name of wanted[n]) { let i = keys.indexOf(name); if (i < 0 && name.length > 5) i = keys.findIndex((k) => k.startsWith(name)); if (i > 0) { col[n] = i; break; } }
    if (needed.every((n) => col[n])) return { row: r, col };
  }
  return null;
}
const PART = { asm: ['assemblyname', 'assembly'], part: ['partname', 'partno', 'part'], nest: ['nestingname', 'nestname', 'nesting'], type: ['parttype', 'type'], th: ['thicknessscant', 'thickness'], gr: ['grade'], L: ['lengthmm', 'length'], W: ['widthmm', 'width'], q: ['quantity', 'qty'], kg: ['weightkg', 'weight'], rem: ['remarks', 'remark'] };
const STOCK = { code: ['stockcodefornesting', 'stockcode'], desc: ['materialdesc', 'materialdescription', 'description'], gr: ['grade'], W: ['width'], th: ['thick', 'thickness'], L: ['length'], q: ['orderqty', 'qty', 'quantity'], dq: ['doqty'], grin: ['grin'], ok: ['macqty'], iss: ['miissuedqty'], loc: ['storagelocation'], rack: ['rackbay'], uom: ['uom'], line: ['bil', 'srno'] };
const UNITS = { unit: ['unitno', 'unit'], date: ['planneddate'], wt: ['totalweightmt', 'totalweight'], doc: ['ifcdocumentnumber', 'documentnumber'], dd: ['documentdescription'] };
const PRIO = { p: ['priority', 'priorityno', 'sequence', 'rank'], nest: ['nestingname', 'nestname', 'nesting', 'nest'], part: ['partname', 'partno', 'part'], unit: ['unitno', 'unit'] };

export function importFile(bytes: Uint8Array, name: string): Imported {
  let sheets: Sheet[]; try { sheets = readXlsx(bytes); } catch { throw new Error('The file could not be opened. Check that it is a normal .xlsx file without a password.'); }
  const tries: ((rows: Row[]) => Imported | null)[] = [
    (g) => { const h = headings(g, PART, ['asm', 'part', 'nest', 'gr', 'kg']); return h && partList(g, h.row, h.col, name); },
    (g) => { const h = headings(g, STOCK, ['desc', 'gr', 'code']); return h && stockList(g, h.row, h.col, name); },
    (g) => { const h = headings(g, UNITS, ['unit', 'date']); return h && unitList(g, h.row, h.col, name); },
    (g) => norms(g, name),
    (g) => { const h = headings(g, PRIO, ['p']); return h && (h.col.nest || h.col.part) ? priorities(g, h.row, h.col, name) : null; },
  ];
  for (const t of tries) for (const s of sheets) { const r = s.rows.length ? t(s.rows) : null; if (r) return r; }
  throw new Error('This file was not recognised. It needs the headings of a stock list, unit part list, fabrication file, priority sheet or report format.');
}

function partList(g: Row[], top: number, c: Cols, name: string): Imported {
  const nests: Record<string, StoredNest> = {}, panels: Record<string, Panel> = {}, subs: Record<string, Subassembly> = {}, issues: Issue[] = [], kinds: Record<string, Set<string>> = {}, scrap: Record<string, number> = {}, lines: Record<string, number> = {};
  let rows = 0, kg = 0, noNest = 0, unit = '';
  for (let r = top + 1; r < g.length; r++) {
    const a = g[r]; if (!a) continue; if (!a[c.nest]) { if (a[c.asm] && a[c.part]) noNest++; continue; }
    const plate = !/prof/i.test(str(a[c.type])) && num(a[c.th]) > 0 && !/^[a-z]/i.test(str(a[c.th]));
    const asm = str(a[c.asm]), id = str(a[c.nest]), part = str(a[c.part]), L = num(a[c.L]), W = num(a[c.W]), q = num(a[c.q]) || 1, w = num(a[c.kg]);
    unit ||= unitNo(asm.split('/')[0]) || unitNo(id); rows++; kg += w;
    const n = (nests[id] ||= { id, plate, th: plate ? num(a[c.th]) : 0, sec: plate ? '' : cleanSection(a[c.th]), gr: cleanGrade(a[c.gr]), L: 0, W: 0, n: 0, m: 0, kg: 0, parts: [], scrap: false });
    n.L = Math.max(n.L, L); n.W = Math.max(n.W, W); n.n += q; n.m += (L * q) / 1000; n.kg += w; if (!n.parts.includes(part)) n.parts.push(part); 
    lines[id] = (lines[id] || 0) + 1; if (/scrap|offcut/i.test(str(a[c.rem]))) scrap[id] = (scrap[id] || 0) + 1;
    (kinds[id] ||= new Set()).add(`${plate ? `${num(a[c.th])} mm` : cleanSection(a[c.th])} ${cleanGrade(a[c.gr])}`);
    // assembly names read unit/panel/part of panel/.../T1, for example U100/DK0/P1/TG/T1
    const s = asm.split('/'), inPanel = !!s[2] && (/^P\d/i.test(s[2]) || /^DK/i.test(s[1])), pid = inPanel ? `${s[1]}/${s[2]}` : s[1] || s[0];
    const p = (panels[pid] ||= { id: pid, kg: 0, n: 0, nests: [], subs: [] }); p.kg += w; p.n += q; if (!p.nests.includes(id)) p.nests.push(id);
    const t = s.findIndex((e) => /^T\d+$/i.test(e));
    if (t > 0) { const sid = s.slice(1, t + 1).join('/'), x = (subs[sid] ||= { id: sid, kg: 0, n: 0, nests: [] }); x.kg += w; x.n += q; if (!x.nests.includes(id)) x.nests.push(id); if (!p.subs.includes(sid)) p.subs.push(sid); }
  }
  if (!rows) throw new Error('The part list has headings but no rows with a nesting name.'); if (!unit) throw new Error('The unit number could not be read from the assembly names.');
  if (noNest) issues.push({ t: `${noNest} parts have no nesting name`, d: 'They are left out until the part list gives them one.' });
  for (const n of Object.values(nests)) {
    n.scrap = scrap[n.id] === lines[n.id]; if (scrap[n.id] && !n.scrap) issues.push({ t: `Nest ${n.id} is only partly from scrap`, d: `${scrap[n.id]} of its ${lines[n.id]} rows say scrap. The app looks for a plate or bar for the whole nest.` });
    if (kinds[n.id].size > 1) { n.mixed = `Its rows have different materials: ${[...kinds[n.id]].join(', ')}. Correct the part list, or choose a plate yourself.`; issues.push({ t: `Nest ${n.id} mixes materials`, d: [...kinds[n.id]].join(', ') + '. One nest is cut from one plate or bar.' }); }
  }
  const round = <T extends { kg: number }>(o: Record<string, T>) => Object.values(o).map((x) => ({ ...x, kg: Math.round(x.kg * 10) / 10 }));
  const data: PartList = { unit, name, rows, kg: Math.round(kg), nests: round(nests).map((n) => ({ ...n, m: Math.round(n.m * 100) / 100 })), panels: round(panels), subs: round(subs), issues };
  return { kind: 'units', id: unit, data, text: `Part list for unit ${unit}: ${data.nests.length} nests, ${data.panels.length} panels` };
}

function stockList(g: Row[], top: number, c: Cols, name: string): Imported {
  const rows: StockRow[] = [], issues: Issue[] = [], lines: Record<string, number> = {}; let date = '';
  for (let r = 1; r < top; r++) for (const v of g[r] || []) date = str(v).match(/DATE\s*:?\s*(.+)/i)?.[1].trim() || date;
  for (let r = top + 1; r < g.length; r++) {
    const a = g[r], d = str(a?.[c.desc]); if (!a || !d) continue; const find = (re: RegExp) => num(d.match(re)?.[1]);
    const plate = /^\s*plate/i.test(d) || num(a[c.th]) > 0, code = str(a[c.code]).trim(), order = num(a[c.q]), q = c.dq ? num(a[c.dq]) : order, hold = Math.max(0, q - (c.ok ? num(a[c.ok]) : q));
    const x: StockRow = { id: 'r' + r, line: str(a[c.line]) || String(r), plate, gr: cleanGrade(a[c.gr]), th: plate ? num(a[c.th]) || find(/Thickness\s*:?\s*([\d.]+)/i) : 0, W: num(a[c.W]) || find(/Width\s*:?\s*([\d.]+)/i), L: num(a[c.L]) || find(/Length\s*:?\s*([\d.]+)/i), sec: plate ? '' : cleanSection(d.match(/Profile\s*:\s*([^,]+)/i)?.[1] ?? ''), q, hold, iss: num(a[c.iss]), grin: str(a[c.grin]).split('/').pop()!, loc: [a[c.loc], a[c.rack]].filter(Boolean).map(str).join(', ').replace(/\s+/g, ' ').trim(), uom: str(a[c.uom]), pre: '', from: 1, w: 3, desc: d.split(',').slice(0, 3).join(',').slice(0, 90) };
    const m = code.match(/^(.*?\D)(\d+)(?:\s*To\s*.*\D(\d+))?$/i);
    if (m) { x.pre = m[1]; x.from = +m[2]; x.w = m[2].length; if (!plate) x.to = +(m[3] || m[2]); }
    if (plate) {
      if (m) { const n = +(m[3] || m[2]) - +m[2] + 1; if (n !== q) issues.push({ t: `Stock code range ${code} does not match its quantity`, d: `The codes cover ${n} plates but the quantity is ${q} (line ${x.line}). The app uses the quantity.` }); lines[x.pre] = (lines[x.pre] || 0) + 1; }
      else { x.pre = `L${x.line}-`; issues.push({ t: `Line ${x.line} has plates without a stock code`, d: `${q} plates, ${x.th} mm ${x.gr}. The app names them ${x.pre}001 onwards.` }); }
      if (hold) issues.push({ t: `${hold} ${hold > 1 ? 'plates' : 'plate'} on line ${x.line} not accepted yet`, d: `${x.th} mm ${x.gr}. The accepted quantity is lower than the delivered quantity, so the app leaves ${hold} out.` });
    }
    if (!plate) {
      const b = barLine(x); if (hold) issues.push({ t: `Part of line ${x.line} is not accepted yet`, d: `${hold} ${x.uom || 'pieces'} of ${b.sec} ${x.gr} are left out.` });
      if (b.unit !== 'pieces') issues.push(b.unit === 'metres' && b.L ? { t: `Line ${x.line} is counted in metres`, d: `${q} m of ${b.sec} ${x.gr} count as ${b.pieces(q)} bars of ${b.L} mm.` } : { t: `The bars on line ${x.line} cannot be counted`, d: `The quantity is ${q} ${x.uom} and ${b.unit === 'metres' ? 'no bar length is given' : 'not a number of bars'}. Use Add stock to enter the bars.` });
    }
    if (c.dq && order > q) issues.push({ t: `Line ${x.line} is not fully delivered`, d: `${q} of ${order} ordered have arrived. Only those count as stock.` });
    if (plate && x.iss) issues.push({ t: `${x.iss} issued on line ${x.line}, without their codes`, d: 'The app takes the lowest codes as issued, after the plates that were issued here.' });
    rows.push(x);
  }
  const at: Record<string, string[]> = {}; for (const x of rows) if (x.plate) for (let i = 0; i < x.q; i++) { const k = `${x.pre}${x.from + i}, GRIN ${x.grin}`; (at[k] ||= []).push(x.line); }
  const twins = new Set(Object.entries(at).filter(([, l]) => l.length > 1).map(([k, l]) => `lines ${l.join(' and ')} (${k.split(',')[0].replace(/\d+$/, '')}, ${k.split(', ')[1]})`));
  for (const t of twins) issues.push({ t: 'Two lines use the same stock codes and GRIN', d: `${t[0].toUpperCase()}${t.slice(1)}. Check the location before issuing, because the code alone does not tell the plates apart.` });
  if (!rows.length) throw new Error('The stock list has headings but no material rows.');
  const again = Object.keys(lines).filter((k) => lines[k] > 1); if (again.length) issues.push({ t: 'The same stock codes are used in more than one delivery', d: `${again.join(', ')}. The app adds the GRIN number to each plate so they stay separate.` });
  return { kind: 'stock', data: { name, date, rows, issues }, text: `Stock list: ${rows.length} lines, ${rows.filter((r) => r.plate).reduce((a, r) => a + r.q, 0).toLocaleString('en-US')} plates` };
}

function unitList(g: Row[], top: number, c: Cols, name: string): Imported {
  const units: UnitList['units'] = [], issues: Issue[] = [], seen = new Set<string>(), twice: string[] = [];
  for (let r = top + 1; r < g.length; r++) {
    const a = g[r]; if (!a) continue; const u = a[c.unit] ? unitNo(a[c.unit]) : '';
    if (u) { units.push({ u, date: isoDay(a[c.date]), wt: num(a[c.wt]), docs: [] }); if (seen.has(u)) twice.push(u); seen.add(u); }
    if (units.length && c.doc && a[c.doc]) units[units.length - 1].docs.push([str(a[c.doc]), str(a[c.dd])]);
  }
  if (!units.length) throw new Error('No unit numbers were found under the Unit No heading.');
  for (const x of units) { const other = x.docs[0]?.[0].match(/U(\d{3,5}[A-Z]?)/i)?.[1].toUpperCase(); if (other && other !== x.u) issues.push({ t: `Unit ${x.u} lists the documents of unit ${other}`, d: 'Check the fabrication file. The document numbers may be swapped.' }); }
  const undated = units.filter((x) => !x.date).length; if (undated) issues.push({ t: `${undated} units have no planned date`, d: 'They go to the end of the priority order.' }); if (twice.length) issues.push({ t: 'Some units are listed twice', d: twice.join(', ') });
  return { kind: 'ifc', data: { name, units, issues }, text: `Fabrication file: ${units.length} units` };
}

function priorities(g: Row[], top: number, c: Cols, name: string): Imported {
  const rows: PriorityList['rows'] = [];
  for (let r = top + 1; r < g.length; r++) { const a = g[r]; if (!a || a[c.p] == null) continue; const nest = c.nest ? str(a[c.nest]) : '', part = c.part ? str(a[c.part]) : ''; if (nest || part) rows.push([num(str(a[c.p]).replace(/^[A-Z]+/i, '')), nest, part, c.unit ? unitNo(a[c.unit]) : '']); }
  if (!rows.length) throw new Error('The priority sheet has headings but no filled priority values.');
  return { kind: 'prio', data: { name, rows, issues: [] }, text: `Priority sheet: ${rows.length} rows` };
}

const NORM: [StageId, string][] = [['blast', 'blastingpriming'], ['cut', 'platecuttingshop'], ['sub', 'subassemblyshop'], ['pproc', 'profileprocessingshop'], ['sup', 'supportsfabrication'], ['panel', 'panelfabrication'], ['esup', 'erectionofsupports'], ['unit', 'unitassembly'], ['paint', 'finalpaintingofunits'], ['erect', 'erectionofunits']];
function norms(g: Row[], name: string): Imported | null {
  let top = 0, col = 0; for (let r = 1; r < Math.min(g.length, 15) && !top; r++) (g[r] || []).forEach((v, i) => { if (key(v).startsWith('productivitynorms')) { top = r; col = i; } }); if (!top) return null;
  const out: NormList['norms'] = {};
  for (let r = top + 1; r < g.length; r++) { const a = g[r]; if (!a) continue; const t = key(a[col + 1]), v = str(a[col]); for (const [id, k] of NORM) if (t.startsWith(k) && /\d/.test(v) && !/^LS/i.test(v)) out[id] = num(v); }
  return { kind: 'norms', data: { name, norms: out, issues: [] }, text: `Report format: ${Object.keys(out).length} daily norms` };
}
