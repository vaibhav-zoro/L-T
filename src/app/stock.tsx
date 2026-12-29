// Dialogs for choosing a plate and adding stock.
import type { Nest, Piece, Shortage } from '../core/types.ts';
import { cleanGrade, cleanSection } from '../core/import.ts';
import { FULL, SCRAP, matchRecord, materialName, pieceFits, plateFill } from '../core/stock.ts';
import { useState } from 'react';
import { useApp } from './store.tsx';
import { Field, num, plural } from './parts.tsx';

export const where = (p: Piece) => [p.from === 'added' ? 'Added stock' : p.from === 'offcut' ? 'Offcut' : '', p.from !== 'added' && p.grin ? `GRIN ${p.grin}` : '', p.L ? `${num(p.L)}${p.W ? ` × ${num(p.W)}` : ''} mm` : '', p.loc].filter(Boolean).join(', ');

export function useStock() {
  const { ask, b, m, run } = useApp();
  const save = (unit: string, n: Nest, p: Piece, how: string) => run(() => b.patch('match', unit, { m: { [n.id]: matchRecord(p) } }, `${how} ${p.code} for ${n.id}`), `${n.id} confirmed`);
  return {
    confirm: (unit: string, n: Nest) => save(unit, n, n.piece!, 'Confirmed'),
    undo: (unit: string, n: Nest) => run(() => b.patch('match', unit, { m: { [n.id]: null } }, `Removed the match for ${n.id}`), 'Match removed'),
    /** Pick from the pieces that fit. */
    choose(unit: string, n: Nest) {
      const free = n.options || (n.plate ? m.pieces.filter((p) => !m.usedBy[p.k]) : m.bars.filter((p) => (m.barUse[p.k] || 0) < p.q)).filter((p) => pieceFits(n, p)).sort((x, y) => +(n.plate && plateFill(n, x) > FULL) - +(n.plate && plateFill(n, y) > FULL) || +(x.gr !== n.gr) - +(y.gr !== n.gr) || x.L * (x.W || 1) - y.L * (y.W || 1));
      ask({ title: n.options ? 'Choose the delivery' : `Choose a ${n.plate ? 'plate' : 'bar'}`, ok: 'Confirm', body: <Pick n={n} free={free} />, onOk: async (f) => {
        if (f.k === 'scrap') return save(unit, n, SCRAP, 'Set'); const p = free.find((x) => x.k === f.k); if (!p) return `Choose one ${n.plate ? 'plate' : 'bar'} from the list.`; return save(unit, n, p, 'Chose');
      } });
    },
    add(s?: Shortage) {
      ask({ title: 'Add stock', ok: 'Add', body: <AddForm s={s} />, onOk: async (f) => {
        const plate = f.kind === 'plate', r = { id: crypto.randomUUID().slice(0, 13), plate, th: plate ? +f.th : 0, sec: plate ? '' : cleanSection(f.sec), gr: cleanGrade(f.gr), L: +f.L, W: plate ? +f.W : 0, q: Math.round(+f.q), code: (f.code || '').trim().slice(0, 40), at: new Date().toISOString() };
        if (plate ? !(r.th > 0) : !r.sec) return plate ? 'Enter the thickness.' : 'Enter the section.'; if (!r.gr) return 'Enter the grade.'; if (!(r.L > 0) || (plate && !(r.W > 0))) return 'Enter the size.'; if (!(r.q > 0 && r.q <= 2000)) return 'Enter a quantity from 1 to 2,000.'; if (!r.code) return 'Enter a code, so the material can be traced.';
        return run(() => b.set('added', r.id, r, `Added ${plural(r.q, plate ? 'plate' : 'bar')} of ${materialName(r)}, ${r.code}`), `${plural(r.q, plate ? 'plate' : 'bar')} added to stock`);
      } });
    },
  };
}
function Pick({ n, free }: { n: Nest; free: Piece[] }) {
  const [q, setQ] = useState(''), list = free.filter((p) => !q || `${p.code} ${where(p)}`.toLowerCase().includes(q.toLowerCase()));
  return <><p>{n.id}, {materialName(n)}. {n.options ? `This stock code is in ${free.length} deliveries that fit.` : `${plural(free.length, 'piece')} in stock ${free.length === 1 ? 'fits' : 'fit'}.`} {n.note}</p>
    {free.length > 8 && <Field label="Search code, GRIN or location"><input id="pick-search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></Field>}
    <div className="choices" role="radiogroup" aria-label="Stock that fits">{list.slice(0, 60).map((p) => <label key={p.k}><input type="radio" name="k" value={p.k} /><span><b>{p.code}</b><small>{where(p)}{p.gr !== n.gr ? `, grade ${p.gr}` : ''}{n.plate ? `, ${(plateFill(n, p) * 100).toFixed(1)}% filled${plateFill(n, p) > FULL ? ', hardly any room for cutting' : ''}` : ''}</small></span></label>)}{n.plate && !n.options && <label><input type="radio" name="k" value="scrap" /><span><b>Scrap</b><small>Cut from scrap, no stock plate needed</small></span></label>}</div>{list.length > 60 && <p className="dim">{list.length - 60} more. Search to find them.</p>}{!free.length && <p className="dim">Nothing free in stock fits. Add stock when it arrives.</p>}</>;
}
function AddForm({ s }: { s?: Shortage }) {
  const { m } = useApp(), n = s?.nest, [kind, setKind] = useState(n && !n.plate ? 'bar' : 'plate'), grades = [...new Set(m.loaded.flatMap((u) => u.nests.map((x) => x.gr)))];
  return <><p>For material that arrived after the stock list was made.{s ? ` ${s.min}.` : ''}</p>
    <div className="form"><Field label="Type"><select name="kind" id="add-kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="plate">Plate</option><option value="bar">Profile bar</option></select></Field>
      {kind === 'plate' ? <Field label="Thickness (mm)"><input name="th" type="number" step="any" min="0" defaultValue={n?.plate ? n.th : ''} /></Field> : <Field label="Section"><input name="sec" placeholder="HP160x8" defaultValue={n && !n.plate ? n.sec : ''} /></Field>}
      <Field label="Grade"><input name="gr" list="grades" defaultValue={n?.gr || ''} /></Field><datalist id="grades">{grades.map((g) => <option key={g} value={g} />)}</datalist>
      <Field label="Length (mm)"><input name="L" type="number" min="1" defaultValue={12000} /></Field>{kind === 'plate' && <Field label="Width (mm)"><input name="W" type="number" min="1" defaultValue={3000} /></Field>}
      <Field label="Quantity"><input name="q" type="number" min="1" max="2000" defaultValue={s?.q || 1} /></Field><Field label="Stock code or delivery number"><input name="code" autoComplete="off" /></Field></div></>;
}
