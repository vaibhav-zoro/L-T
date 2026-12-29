// Which plate or bar each nest is cut from.
import type { Nest, Offcut, Piece, Snapshot, State, StockList, StockRow, Unit } from './types.ts';
import { dayOfStamp } from './dates.ts';

const STEEL = 7.85; // kg for 1 m2 at 1 mm
/** Above this share of the plate there is hardly any room left for cutting gaps and edges. */
export const FULL = 0.985;

// ---------- reading stock lines

/** OD550.0X25.0 and OD550X25 are the same section. */
export const sectionKey = (s: string) => s.replace(/(\d)\.0+(?=X|$)/g, '$1').replace(/^(?:OD|CHS|PIPE|TUBE)(?=\d)/, 'OD');

/** Section, length and number of pieces of a bar line. Tubes carry their length in the section name, and some lines are counted in metres. */
export function barLine(r: Pick<StockRow, 'sec' | 'L' | 'uom'>): { sec: string; L: number; pieces(q: number): number; unit: 'pieces' | 'metres' | 'weight' } {
  const m = r.L ? null : r.sec.match(/^(.*\d)X(\d+(?:\.\d+)?)MM$/), long = !!m && +m[2] >= 1000, L = long ? +m![2] : r.L, u = r.uom.toLowerCase().replace(/[^a-z]/g, '');
  const unit = /^(m|mtrs?|met(er|re)s?|rm|lm)$/.test(u) ? 'metres' : /^(kgs?|mt|t|ton(ne)?s?)$/.test(u) ? 'weight' : 'pieces';
  return { sec: sectionKey(long ? m![1] : r.sec), L, unit, pieces: (q) => unit === 'pieces' ? q : unit === 'metres' && L ? Math.floor(q / (L / 1000) + 1e-6) : 0 };
}

/** The day the stock list describes: the date written in it, or the day it was uploaded. */
export function stockDay(s: StockList | null): string {
  if (!s) return ''; const t = (s.date || '').trim(), two = (v: string) => v.padStart(2, '0'), a = t.match(/^(\d{4})-(\d\d)-(\d\d)/), b = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (a) return a[0]; if (b) return `${b[3]}-${two(b[2])}-${two(b[1])}`;
  if (/[a-z]{3}/i.test(t) && !Number.isNaN(Date.parse(t))) return dayOfStamp(t);
  return s.at ? dayOfStamp(s.at) : '';
}

// ---------- what is in stock

export interface Stock { pieces: Piece[]; bars: Piece[]; byKey: Record<string, Piece> }
/** A confirmed match. issued = the time stores started it, or "" */
interface Claim { unit: string; nest: string; k: string; code: string; p?: Snapshot | null; issued: string }

function listClaims(state: State): Claim[] {
  return Object.entries(state.match).flatMap(([unit, x]) => Object.entries(x.m || {}).flatMap(([nest, m]) => m?.k ? [{ unit, nest, k: m.k, code: m.code, p: m.p, issued: state.progress[`${unit}_stores`]?.items?.[nest]?.s || '' }] : []));
}

/** Finds a piece by its saved key. A bar line keeps its match when only its line number changed. */
export function findPiece(stock: Stock, k: string): Piece | undefined {
  if (stock.byKey[k] || !k.startsWith('bar~')) return stock.byKey[k];
  const start = k.slice(0, k.lastIndexOf('~') + 1), same = stock.bars.filter((b) => b.k.startsWith(start)); return same.length === 1 ? same[0] : undefined;
}

/** Turns the stock list, added stock and offcuts into single plates and lines of bars. */
export function listStock(state: State): Stock {
  const stock: Stock = { pieces: [], bars: [], byKey: {} }, { byKey } = stock, claims = listClaims(state), day = stockDay(state.stock);
  const add = (list: Piece[], p: Piece) => { while (byKey[p.k]) p.k += '+'; byKey[p.k] = p; list.push(p); return p; };
  const reserved = new Set(claims.map((c) => c.k)), issued = new Set(claims.filter((c) => c.issued).map((c) => c.k));
  // Plates issued here up to the day of the list are part of its issued quantity, so they must not be taken off twice.
  const counted = (c: Claim) => !!c.issued && !!day && dayOfStamp(c.issued) <= day, known = new Set(claims.filter(counted).map((c) => c.k)), gone = new Set<string>();
  for (const r of state.stock?.rows || []) {
    const common = { grin: r.grin, th: r.th, gr: r.gr, W: r.W, loc: r.loc, from: 'list' as const, row: r.id };
    if (!r.plate) { if (r.sec) { const b = barLine(r); add(stock.bars, { ...common, sec: b.sec, L: b.L, k: `bar~${r.sec}~${r.gr}~${r.grin}~${r.line}`, code: r.sec, plate: false, q: Math.max(0, b.pieces(r.q - r.hold - r.iss)) }); } continue; }
    const line: Piece[] = []; for (let i = 0; i < r.q; i++) { const code = r.pre + String(r.from + i).padStart(r.w, '0'); line.push(add(stock.pieces, { ...common, sec: '', L: r.L, k: `${code}~${r.grin}`, code, plate: true, q: 1 })); }
    // The list gives quantities, not codes: the lowest codes count as issued, the highest as not accepted. Plates reserved here go last, issued ones never.
    const leave = (n: number, order: Piece[]) => { for (const p of [...order.filter((x) => !reserved.has(x.k)), ...order.filter((x) => reserved.has(x.k))]) { if (n <= 0) return; if (gone.has(p.k) || issued.has(p.k)) continue; gone.add(p.k); n--; } };
    leave(r.hold, [...line].reverse()); leave(r.iss - line.filter((p) => known.has(p.k)).length, line);
  }
  stock.pieces = stock.pieces.filter((p) => !gone.has(p.k)); for (const k of gone) delete byKey[k];
  for (const c of claims) if (counted(c)) { const b = findPiece(stock, c.k); if (b && !b.plate) b.q++; } // their use is counted again below
  for (const a of Object.values(state.added)) {
    const common = { grin: 'added', th: a.th, sec: sectionKey(a.sec), gr: a.gr, L: a.L, W: a.W, loc: a.loc || '', from: 'added' as const };
    if (a.plate) for (let i = 1; i <= a.q; i++) add(stock.pieces, { ...common, k: `add~${a.id}~${i}`, code: a.code + (a.q > 1 ? '-' + i : ''), plate: true, q: 1 });
    else add(stock.bars, { ...common, k: `add~${a.id}`, code: a.code || a.sec, plate: false, q: a.q });
  }
  for (const o of Object.values(state.offcuts) as Offcut[]) add(stock.pieces, { k: `off~${o.id}`, code: o.code, grin: o.grin || '', plate: true, th: o.th, sec: '', gr: o.gr, L: o.L, W: o.W, q: 1, loc: 'From ' + o.from, from: 'offcut' });
  return stock;
}

// ---------- does it fit

type Size = Pick<Piece, 'th' | 'gr' | 'L' | 'W'>; type Bar = Pick<Piece, 'sec' | 'gr' | 'L'>;
/** The grade of the nest itself, or one that central planning approved in its place. */
export const gradeOk = (n: Nest, p: { gr: string }) => p.gr === n.gr || !!n.grades?.includes(p.gr);
/** Area of all parts on a plate nest, m2. */
export const partsArea = (n: Pick<Nest, 'kg' | 'th'>) => n.th ? n.kg / (STEEL * n.th) : 0;
/** Share of the plate that the parts cover. */
export const plateFill = (n: Nest, p: Size) => p.L && p.W ? partsArea(n) / ((p.L * p.W) / 1e6) : 0;
/** A plate fits when material matches, the largest part lies on it either way round, and it has enough area for all parts. */
export function plateFits(n: Nest, p: Size) {
  const size = (p.L >= n.L && p.W >= n.W) || (p.L >= n.W && p.W >= n.L);
  return p.th === n.th && gradeOk(n, p) && size && (p.L * p.W) / 1e6 >= partsArea(n) - 0.01;
}
/** Bar length a nest needs, mm: its longest part, or all its parts one after the other. */
export const barNeed = (n: Pick<Nest, 'L' | 'm'>) => Math.max(n.L, Math.round(n.m * 1000) - 5); // the saved total is rounded to 10 mm
const barKind = (n: Nest, b: Bar) => sectionKey(b.sec) === sectionKey(n.sec) && gradeOk(n, b);
export const barFits = (n: Nest, b: Bar) => barKind(n, b) && (!b.L || b.L >= barNeed(n));
export const pieceFits = (n: Nest, p: Piece) => p.plate === n.plate && (n.plate ? plateFits(n, p) : barFits(n, p));
const tight = (n: Nest, p: Piece) => n.plate && plateFill(n, p) > FULL;
const percent = (v: number) => `${(Math.min(v, 1) * 100).toFixed(1)}%`;

/** K08A001 and K08A0001 are the same code. Returns "" when the text is not a code. */
export function codeKey(code: string) { const m = code.trim().toUpperCase().match(/^(.*\D)0*(\d+)$/); return m ? `${m[1]}|${m[2]}` : ''; }
const rowHolds = (r: StockRow, key: string) => { const i = key.lastIndexOf('|'), no = +key.slice(i + 1); return !!r.pre && r.pre.toUpperCase() === key.slice(0, i) && no >= r.from && no <= (r.to || r.from + r.q - 1); };

/** What is saved with a confirmed match. The size stays known after the plate has left the stock list. */
export const matchRecord = (p: Piece) => ({ k: p.k, code: p.code, p: p.from === 'scrap' ? null : { th: p.th, sec: p.sec, gr: p.gr, L: p.L, W: p.W, grin: p.grin } });

// ---------- matching

export const SCRAP: Piece = { k: 'scrap', code: 'Scrap', grin: '', plate: true, th: 0, sec: '', gr: '', L: 0, W: 0, q: 1, loc: '', from: 'scrap' };
/** Free pieces that are the same for choosing: one size of plate, one offcut or one line of bars. */
interface Rack { like: Piece; size: number; free: Piece[]; got: Nest[] }

/**
 * Gives every nest a match, in this order:
 *  1. what the planner confirmed, as long as it is still in stock, still fits and has one user
 *  2. the plate or bar whose stock code is the nest name
 *  3. the smallest free offcut, plate or bar that fits. An earlier pick moves to another plate when that covers one more nest
 * Units and nests go in priority order, and no plate is offered twice.
 */
export function matchStock(state: State, units: Unit[], stock: Stock) {
  const usedBy: Record<string, string> = {}, barUse: Record<string, number> = {}, name = (c: Claim) => `${c.unit} ${c.nest}`;

  // 1. confirmed. Issued plates come first, because they have left the store. A nest that is no longer in the part list keeps only what was issued.
  const order = new Map<string, number>(), nests = new Map<string, Nest>(); for (const u of units) for (const n of u.nests) { const id = `${u.u} ${n.id}`; order.set(id, order.size); nests.set(id, n); }
  const claims = listClaims(state).sort((a, b) => +!a.issued - +!b.issued || (order.get(name(a)) ?? 1e9) - (order.get(name(b)) ?? 1e9));
  for (const c of claims) {
    const n = nests.get(name(c)); if (!n && !c.issued) continue;
    if (c.k === 'scrap') { if (n) { n.match = 'confirmed'; n.piece = SCRAP; } continue; }
    const p = findPiece(stock, c.k), what = p?.plate === false || c.k.startsWith('bar~') ? 'Bar' : 'Plate', free = !p || (p.plate ? !usedBy[p.k] : (barUse[p.k] || 0) < p.q);
    const wrong = !p ? (c.issued && !(c.p && n) ? '' : c.issued ? (pieceFits(n!, { ...SCRAP, ...c.p!, plate: n!.plate }) ? '' : 'no longer fits this nest') : 'is not in the current stock list')
      : n && !pieceFits(n, p) ? 'no longer fits this nest' : free ? '' : p.plate ? `is also confirmed for ${usedBy[p.k]}` : 'has none left: other nests use them all';
    if (wrong && !c.issued) { n!.note = `${what} ${c.code} was confirmed, but it ${wrong}.`; continue; }
    if (n) { n.match = 'confirmed'; n.piece = p || { ...SCRAP, ...(c.p || {}), plate: n.plate, k: c.k, code: c.code || 'Removed', from: 'gone' }; if (wrong) n.problem = `${what} ${c.code} is already issued, but it ${wrong}.`; }
    if (p && !p.plate) barUse[p.k] = (barUse[p.k] || 0) + 1; else usedBy[p?.k || c.k] ||= name(c);
  }

  const offered: Record<string, string> = {}, barOffer = { ...barUse };
  const isFree = (p: Piece) => !usedBy[p.k] && !offered[p.k], barLeft = (b: Piece) => (barOffer[b.k] || 0) < b.q;
  const hold = (p: Piece, by: string) => { if (p.plate) offered[p.k] = by; else barOffer[p.k] = (barOffer[p.k] || 0) + 1; };
  const offer = (u: Unit, n: Nest, p: Piece) => { n.match = 'suggested'; n.piece = p; hold(p, `${u.u} ${n.id}`); };

  // 2. nests named after a stock code
  const byCode: Record<string, Piece[]> = {}, rows = state.stock?.rows || [], waiting = 'a nest that is waiting for a choice';
  for (const p of stock.pieces) { const k = codeKey(p.code); if (k) (byCode[k] ||= []).push(p); }
  for (const u of units) for (const n of u.nests) {
    if (n.mixed && n.match !== 'confirmed') n.note ||= n.mixed;
    const key = codeKey(n.id); if (n.match === 'confirmed' || n.scrap || n.note || !key) continue;
    if (!n.plate) {
      const lines = rows.filter((r) => !r.plate && rowHolds(r, key)); if (!lines.length) continue;
      const fit = stock.bars.filter((b) => lines.some((r) => r.id === b.row) && barFits(n, b) && barLeft(b));
      if (fit.length === 1) { offer(u, n, fit[0]); n.exact = true; } else if (fit.length) { n.match = 'choose'; n.options = fit; hold(fit[0], waiting); } else n.note = `Bar ${n.id} is in the stock list, but it is a different size or already used.`;
      continue;
    }
    const same = byCode[key] || [], fit = same.filter((p) => isFree(p) && plateFits(n, p));
    if (fit.length === 1) { offer(u, n, fit[0]); n.exact = true; }
    else if (fit.length) { n.match = 'choose'; n.options = fit; hold(fit[0], waiting); } // one plate is kept back, not every delivery
    else if (same.length) {
      const right = same.filter((p) => p.th === n.th && gradeOk(n, p)), taken = right.find((p) => !isFree(p));
      n.note = !right.length ? `Plate ${same[0].code} in stock is ${same[0].th} mm ${same[0].gr}, not the material this nest needs.` : taken ? `Plate ${taken.code} is already used by ${usedBy[taken.k] || offered[taken.k]}.` : `Plate ${right[0].code} in stock is too small for this nest.`;
    } else if (rows.some((r) => r.plate && rowHolds(r, key))) n.note = `Plate ${n.id} is in the stock list, but it is not accepted yet or already issued.`;
  }

  // 3. by material and size
  const racks: Record<string, Rack[]> = {}, seen: Record<string, Rack> = {}, shelf = (p: { plate: boolean; th: number; sec: string }) => p.plate ? `${p.th}` : sectionKey(p.sec);
  const stack = (id: string, p: Piece, free: Piece[]) => { const r = seen[id]; if (r) r.free.push(...free); else (racks[shelf(p)] ||= []).push(seen[id] = { like: p, size: p.plate ? p.L * p.W : p.L || 1e9, free, got: [] }); };
  for (const p of stock.pieces) if (isFree(p)) stack(p.from === 'offcut' ? p.k : `${p.th}|${p.gr}|${p.L}|${p.W}`, p, [p]);
  for (const b of stock.bars) { const left = b.q - (barOffer[b.k] || 0); if (left > 0) stack(b.k, b, Array<Piece>(left).fill(b)); }
  for (const k in racks) racks[k].sort((a, b) => a.size - b.size || +(b.like.from === 'offcut') - +(a.like.from === 'offcut'));
  const fitting = (n: Nest) => { const all = (racks[shelf(n)] || []).filter((r) => pieceFits(n, r.like)); return [...all.filter((r) => r.like.gr === n.gr), ...all.filter((r) => r.like.gr !== n.gr)]; };
  const put = (n: Nest, r: Rack, p: Piece) => { n.piece = p; r.got.push(n); };
  /** Takes a free piece, or moves an earlier pick to make room. */
  const place = (n: Nest, tried: Set<Rack>): boolean => {
    const ok = fitting(n).filter((r) => !tried.has(r) && !tight(n, r.like)), open = ok.find((r) => r.free.length); if (open) { put(n, open, open.free.shift()!); return true; }
    for (const r of ok) {
      tried.add(r);
      for (const other of [...r.got].reverse()) { const p = other.piece!; if (place(other, tried)) { r.got.splice(r.got.indexOf(other), 1); put(n, r, p); return true; } }
    }
    return false;
  };
  for (const u of units) for (const n of u.nests) {
    if (n.match !== 'short') continue;
    if (n.scrap && !n.note) { n.match = 'suggested'; n.piece = SCRAP; continue; }
    if (!n.note && place(n, new Set())) { n.match = 'suggested'; continue; }
    const r = fitting(n).find((x) => x.free.length);
    if (r) { // it fits, but a person decides: the named or confirmed plate cannot be used, or the plate is nearly full
      n.match = 'choose'; const p = r.free.shift()!; n.note ||= `The parts fill ${percent(plateFill(n, p))} of the best free plate (${p.L} × ${p.W} mm). Check the cutting gaps.`; continue;
    }
    if (n.note) continue; const kind = (racks[shelf(n)] || []).filter((x) => !n.plate && barKind(n, x.like)), long = Math.max(0, ...kind.map((x) => x.like.L));
    if (long && barNeed(n) > n.L && long >= n.L && long < barNeed(n)) n.note = `Its parts are ${(barNeed(n) / 1000).toFixed(1)} m in total, longer than any free bar (${(long / 1000).toFixed(1)} m).`;
  }

  for (const u of units) for (const n of u.nests) { const p = n.piece; if (p && p.from !== 'scrap' && !n.problem) { if (n.plate && p.L && tight(n, p)) n.warn = `The parts fill ${percent(plateFill(n, p))} of this plate. Check the cutting gaps.`; else if (!n.plate && !p.L && p.from !== 'gone') n.warn = 'The stock list gives no length for this bar.'; } }
  return { usedBy, barUse };
}

export const materialName = (n: { plate: boolean; th: number; sec: string; gr: string }) => n.plate ? `${n.th} mm ${n.gr}` : `${n.sec.replace(/X/g, ' × ')} ${n.gr}`;
