// The work items of each stage, and whether each one can start.
import type { Item, Progress, StageId, State, Unit } from './types.ts';
import { STAGE } from './stages.ts';
import { materialName } from './stock.ts';

const TYPICAL_PLATE = 36; // m2, used for area until a nest has a plate
export const progressKey = (unit: string, stage: StageId) => `${unit}_${stage}`;

/** Builds every item of a unit. An item waits until all items it is made from are finished. */
export function buildItems(state: State, unit: Unit): Partial<Record<StageId, Item[]>> {
  const out: Partial<Record<StageId, Item[]>> = {}, made: Record<string, Item> = {}, part = unit.part!, extra = state.setup?.extra?.[unit.u] || {};
  const add = (stage: StageId, id: string, sub: string, q: number, needs: [StageId, string][], more: Partial<Item> = {}, blocked = '', label = id) => {
    const p: Progress = state.progress[progressKey(unit.u, stage)]?.items?.[id] || {};
    let why = '', on: StageId | undefined;
    if (!p.s) {
      const open = needs.map(([s, i]) => made[`${s}|${i}`]).find((x) => x && x.state !== 'done');
      if (blocked) why = blocked; else if (open) { why = `Waiting for ${STAGE[open.stage].name.toLowerCase()}: ${open.label}`; on = open.stage; }
    }
    const item: Item = { id, label, sub, unit: unit.u, stage, q, why, on, s: p.s, f: p.f, h: p.h, r: p.r, by: p.by, state: p.f ? 'done' : p.h ? 'hold' : p.s ? 'run' : why ? 'wait' : 'ready', ...more };
    made[`${stage}|${id}`] = item; (out[stage] ||= []).push(item);
  };

  for (const n of unit.nests) {
    const kind = n.plate ? 'plate' : 'bar', ok = n.match === 'confirmed', sub = materialName(n) + (ok ? `, ${kind} ${n.piece!.code}` : ''), parts = `${n.n} ${n.n === 1 ? 'part' : 'parts'}`;
    const area = !n.plate || n.piece?.from === 'scrap' ? 0 : n.piece?.L ? (n.piece.L * n.piece.W) / 1e6 : TYPICAL_PLATE, km = n.m / 1000;
    add('stores', n.id, sub, 1, [], { nest: n }, ok ? '' : n.match === 'short' ? `No matching ${kind} in stock` : `The planner has not confirmed the ${kind}`);
    add('blast', n.id, sub, area * 2, [['stores', n.id]], { nest: n });
    if (n.plate) add('cut', n.id, `${sub}, ${parts}`, area, [['blast', n.id]], { nest: n });
    else { add('pcut', n.id, `${sub}, ${parts}`, km, [['blast', n.id]], { nest: n }); add('pproc', n.id, sub, km, [['pcut', n.id]], { nest: n }); }
  }
  const isPlate = Object.fromEntries(unit.nests.map((n) => [n.id, n.plate])), from = (id: string): [StageId, string] => [isPlate[id] ? 'cut' : 'pproc', id];
  const mt = (kg: number) => `${(kg / 1000).toFixed(kg < 10000 ? 2 : 1)} MT`, total = part.panels.reduce((a, p) => a + p.kg, 0) || 1;
  for (const s of part.subs) add('sub', s.id, `${s.n} parts, ${mt(s.kg)}`, s.kg / 1000, s.nests.map(from));
  const sup = +(extra.sup || 0), pad = !!extra.pad;
  if (sup > 0) add('sup', 'Supports', `${sup} MT`, sup, []);
  if (pad) add('pad', 'Padeyes', 'Lump sum', 1, []);
  for (const p of part.panels) add('panel', p.id, `${p.n} parts, ${mt(p.kg)}`, p.kg / total, [...p.nests.map(from), ...p.subs.map((s): [StageId, string] => ['sub', s])]);
  const panels = part.panels.map((p): [StageId, string] => ['panel', p.id]), name = `Unit ${unit.u}`, weight = mt(part.kg);
  if (sup > 0) add('esup', 'Supports', `${sup} MT`, sup, [['sup', 'Supports'], ...panels]);
  if (pad) add('epad', 'Padeyes', 'Lump sum', 1, [['pad', 'Padeyes'], ...panels]);
  add('unit', name, weight, 1, [...panels, ...(sup > 0 ? [['esup', 'Supports'] as [StageId, string]] : []), ...(pad ? [['epad', 'Padeyes'] as [StageId, string]] : [])]);
  add('paint', name, weight, 1, [['unit', name]]);
  add('erect', name, weight, 1, [['paint', name]]);
  return out;
}

/** Later items that already started and rest on this one. They must be undone first. */
export function startedAfter(unit: Unit, stage: StageId, id: string): string[] {
  const uses: Partial<Record<StageId, (x: Item) => boolean>> = {}, same = (x: Item) => x.id === id, all = () => true, part = unit.part!;
  const fromNest = (x: Item) => [...part.subs, ...part.panels].some((o) => o.id === x.id && o.nests.includes(id));
  if (stage === 'stores') uses.blast = same;
  if (stage === 'blast') uses.cut = uses.pcut = same;
  if (stage === 'pcut') uses.pproc = same;
  if (stage === 'cut' || stage === 'pproc') uses.sub = uses.panel = fromNest;
  if (stage === 'sub') uses.panel = (x) => part.panels.some((p) => p.id === x.id && p.subs.includes(id));
  if (stage === 'sup') uses.esup = all;
  if (stage === 'pad') uses.epad = all;
  if (stage === 'panel') uses.esup = uses.epad = uses.unit = all;
  if (stage === 'esup' || stage === 'epad') uses.unit = all;
  if (stage === 'unit') uses.paint = all;
  if (stage === 'paint') uses.erect = all;
  return (Object.keys(uses) as StageId[]).flatMap((s) => (unit.stages[s]?.items || []).filter((x) => (x.s || x.f) && uses[s]!(x)).map((x) => `${STAGE[s].name}: ${x.label}`));
}
