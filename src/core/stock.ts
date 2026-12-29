// Which plate or bar each nest is cut from.
import type { AddedStock, Nest, Offcut, Piece, State, StockRow, Unit } from './types.ts';

const STEEL = 7.85; // kg for 1 m2 at 1 mm

export interface Stock { pieces: Piece[]; bars: Piece[]; byKey: Record<string, Piece> }

/** Turns the stock list, added stock and offcuts into single plates and lines of bars. */
export function listStock(rows: StockRow[], added: AddedStock[], offcuts: Offcut[]): Stock {
  const pieces: Piece[] = [], bars: Piece[] = [], byKey: Record<string, Piece> = {};
  const add = (list: Piece[], p: Piece) => { while (byKey[p.k]) p.k += '+'; byKey[p.k] = p; list.push(p); };
  for (const r of rows) {
    const common = { grin: r.grin, th: r.th, sec: r.sec, gr: r.gr, L: r.L, W: r.W, loc: r.loc, from: 'list' as const, row: r.id };
    if (r.plate) for (let i = 0; i < r.q - r.hold - r.iss; i++) { const code = r.pre + String(r.from + i).padStart(r.w, '0'); add(pieces, { ...common, k: `${code}~${r.grin}`, code, plate: true, q: 1 }); }
    else if (r.sec) add(bars, { ...common, k: `bar~${r.sec}~${r.gr}~${r.grin}~${r.line}`, code: r.sec, plate: false, q: r.q - r.iss });
  }
  for (const a of added) {
    const common = { grin: 'added', th: a.th, sec: a.sec, gr: a.gr, L: a.L, W: a.W, loc: a.loc || '', from: 'added' as const };
    if (a.plate) for (let i = 1; i <= a.q; i++) add(pieces, { ...common, k: `add~${a.id}~${i}`, code: a.code + (a.q > 1 ? '-' + i : ''), plate: true, q: 1 });
    else add(bars, { ...common, k: `add~${a.id}`, code: a.code || a.sec, plate: false, q: a.q });
  }
  for (const o of offcuts) add(pieces, { k: `off~${o.id}`, code: o.code, grin: 'offcut', plate: true, th: o.th, sec: '', gr: o.gr, L: o.L, W: o.W, q: 1, loc: 'From ' + o.from, from: 'offcut' });
  return { pieces, bars, byKey };
}

/** A plate fits when material matches, the largest part lies on it either way round, and it has enough area for all parts. */
export function plateFits(n: Nest, p: Piece) {
  const size = (p.L >= n.L && p.W >= n.W) || (p.L >= n.W && p.W >= n.L), partsArea = n.kg / (STEEL * n.th);
  return p.th === n.th && p.gr === n.gr && size && (p.L * p.W) / 1e6 >= partsArea - 0.01;
}
export const barFits = (n: Nest, b: Piece) => b.sec === n.sec && b.gr === n.gr && (!b.L || b.L >= n.L);

/** K08A001 and K08A0001 are the same code. Returns "" when the text is not a code. */
export function codeKey(code: string) { const m = code.trim().toUpperCase().match(/^(.*\D)0*(\d+)$/); return m ? `${m[1]}|${m[2]}` : ''; }
const rowHolds = (r: StockRow, key: string) => { const i = key.lastIndexOf('|'), no = +key.slice(i + 1); return !!r.pre && r.pre.toUpperCase() === key.slice(0, i) && no >= r.from && no <= (r.to || r.from + r.q - 1); };

const SCRAP: Piece = { k: 'scrap', code: 'Scrap', grin: '', plate: true, th: 0, sec: '', gr: '', L: 0, W: 0, q: 1, loc: '', from: 'scrap' };

/**
 * Gives every nest a match, in this order:
 *  1. what the planner confirmed
 *  2. the plate or bar whose stock code is the nest name
 *  3. the smallest free offcut that fits, then the smallest free plate (or the first bar) that fits
 * Units and nests go in priority order, and no plate is offered twice.
 */
export function matchStock(state: State, units: Unit[], stock: Stock) {
  const usedBy: Record<string, string> = {}, barUse: Record<string, number> = {};
  for (const u in state.match) for (const [nest, m] of Object.entries(state.match[u].m || {})) {
    if (!m?.k || m.k === 'scrap') continue;
    if (stock.byKey[m.k] && !stock.byKey[m.k].plate) barUse[m.k] = (barUse[m.k] || 0) + 1; else usedBy[m.k] = `${u} ${nest}`;
  }
  const offered: Record<string, string> = {}, barOffer = { ...barUse };
  const isFree = (p: Piece) => !usedBy[p.k] && !offered[p.k], barLeft = (b: Piece) => (barOffer[b.k] || 0) < b.q;
  const offer = (u: Unit, n: Nest, p: Piece) => { n.match = 'suggested'; n.piece = p; if (p.plate) offered[p.k] = `${u.u} ${n.id}`; else barOffer[p.k] = (barOffer[p.k] || 0) + 1; };

  // 1. confirmed
  for (const u of units) for (const n of u.nests) {
    const m = state.match[u.u]?.m?.[n.id]; if (!m?.k) continue;
    n.match = 'confirmed'; n.piece = m.k === 'scrap' ? SCRAP : stock.byKey[m.k] || { ...SCRAP, k: m.k, code: m.code || 'Removed', from: 'gone' };
  }

  // 2. nests named after a stock code
  const byCode: Record<string, Piece[]> = {}, rows = state.stock?.rows || [], held: Piece[] = [];
  for (const p of stock.pieces) { const k = codeKey(p.code); if (k) (byCode[k] ||= []).push(p); }
  for (const u of units) for (const n of u.nests) {
    const key = codeKey(n.id); if (n.match === 'confirmed' || n.scrap || !key) continue;
    if (!n.plate) {
      const lines = rows.filter((r) => !r.plate && rowHolds(r, key)); if (!lines.length) continue;
      const fit = stock.bars.filter((b) => lines.some((r) => r.id === b.row) && barFits(n, b) && barLeft(b));
      if (fit.length === 1) { offer(u, n, fit[0]); n.exact = true; } else if (fit.length) { n.match = 'choose'; n.options = fit; } else n.note = `Bar ${n.id} is in the stock list, but it is a different size or already used.`;
      continue;
    }
    const same = byCode[key] || [], fit = same.filter((p) => isFree(p) && plateFits(n, p));
    if (fit.length === 1) { offer(u, n, fit[0]); n.exact = true; }
    else if (fit.length) { n.match = 'choose'; n.options = fit; held.push(...fit); }
    else if (same.length) {
      const right = same.filter((p) => p.th === n.th && p.gr === n.gr), taken = right.find((p) => !isFree(p));
      n.note = !right.length ? `Plate ${same[0].code} in stock is ${same[0].th} mm ${same[0].gr}, not the material this nest needs.` : taken ? `Plate ${taken.code} is already used by ${usedBy[taken.k] || offered[taken.k]}.` : `Plate ${right[0].code} in stock is too small for this nest.`;
    } else if (rows.some((r) => r.plate && rowHolds(r, key))) n.note = `Plate ${n.id} is in the stock list, but it is not accepted yet or already issued.`;
  }
  for (const p of held) offered[p.k] = 'a nest that is waiting for a choice';

  // 3. by material and size
  const free: Record<string, Piece[]> = {};
  for (const p of stock.pieces) if (!usedBy[p.k]) (free[`${p.th}|${p.gr}`] ||= []).push(p);
  for (const k in free) free[k].sort((a, b) => +(b.from === 'offcut') - +(a.from === 'offcut') || a.L * a.W - b.L * b.W);
  for (const u of units) for (const n of u.nests) {
    if (n.match !== 'short') continue;
    if (n.scrap) { n.match = 'suggested'; n.piece = SCRAP; continue; }
    const p = n.plate ? (free[`${n.th}|${n.gr}`] || []).find((x) => isFree(x) && plateFits(n, x)) : stock.bars.find((b) => barFits(n, b) && barLeft(b));
    if (p && n.note) n.match = 'choose'; // the named plate cannot be used: a person decides
    else if (p) offer(u, n, p);
  }
  return { usedBy, barUse };
}

export const materialName = (n: { plate: boolean; th: number; sec: string; gr: string }) => n.plate ? `${n.th} mm ${n.gr}` : `${n.sec.replace(/X/g, ' × ')} ${n.gr}`;
