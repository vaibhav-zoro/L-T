import { useState } from 'react';
import { useApp } from '../store.tsx';
import { Bar, date, Empty, Field, Head, Link, Logic, num, pct, plural, Table, Tabs, Tag, useMore } from '../parts.tsx';
import { LineMap, Strip } from '../LineMap.tsx';
import { StageGantt } from '../Gantt.tsx';
import type { Item, StageId, Status, Unit } from '../../core/types.ts';
import { today } from '../../core/dates.ts';
import { MissingButton } from './Overview.tsx';

type Show = 'all' | 'built' | 'can' | 'needs' | 'done' | 'none';
const TESTS: Record<Show, (u: Unit) => boolean> = { all: () => true, built: (u) => !!u.started && !u.finished, can: (u) => !!u.part && !u.started && u.status === 'ready', needs: (u) => !!u.part && !u.finished && u.checks.some((c) => c.state === 'no' || c.state === 'part'), done: (u) => !!u.finished, none: (u) => !u.part };

export function Units() { const { m, params } = useApp(), u = m.byId[params.u]; return u ? <UnitPage u={u} /> : <UnitList />; }

function UnitList() {
  const { m } = useApp(), [show, setShow] = useState<Show>('all'), [q, setQ] = useState(''), list = m.units.filter((u) => TESTS[show](u) && u.u.toLowerCase().includes(q.trim().toLowerCase())), { n, more } = useMore(list.length, 30, show + q);
  return <><Head title="Units" text="Every unit in priority order, with its stages and what it still needs." />
    {!m.units.length ? <Empty title="No units yet"><p>Upload the fabrication file or a unit part list.</p><Link to="files" className="main">Go to files</Link></Empty> : <section>
      <div className="split"><Tabs<Show> label="Filter units" value={show} onChange={setShow} list={([['all', 'All'], ['built', 'Being built'], ['can', 'Can start'], ['needs', 'Needs something'], ['done', 'Finished'], ['none', 'No part list']] as [Show, string][]).map(([id, t]) => ({ id, t, n: m.units.filter(TESTS[id]).length }))} /><Field label="Find a unit"><input id="unit-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
      <Table className="units" cols={[{ t: 'Unit' }, { t: 'Priority', n: true }, { t: 'Status' }, { t: 'Stages' }, { t: 'Built', n: true }, { t: 'Planned finish' }, { t: 'Expected finish' }, { t: 'Still needs' }]} rows={list.slice(0, n).map((u) => { const need = u.checks.filter((c) => c.state === 'no' || c.state === 'part'); return { key: u.u, cells: [<Link to="units" params={{ u: u.u }}>Unit {u.u}</Link>, u.priority, <Tag s={u.status} />, u.part ? <Strip u={u} /> : '', u.part ? pct(u.progress) : '', date(u.plannedFinish), u.expected && u.slip ? <span className="red">{date(u.expected)}</span> : date(u.expected), u.finished ? '' : u.part ? need.map((c) => c.name).join(', ') || 'Nothing' : 'Part list'] }; })} />{!list.length && <p className="dim">No units match.</p>}{more}
    </section>}
    <Logic rules={[
      ['Priority', 'The unit with the earliest planned date is number 1. Change a date under Schedule to move a unit.'],
      ['Status', 'Finished when erection is finished. On hold or late when any open stage is. Otherwise in progress once work has started, and ready when an item can start.'],
      ['Stages', 'One square for each stage from stores to erection, filled by the share that is finished. The colours are those of the line on the Overview page.'],
      ['Expected finish', 'The work that is left, at the daily norm, from today, in the same order and with the same bays as the plan. It turns red when it is later than the planned finish.'],
      ['Still needs', 'A part list, material for every nest, confirmed plates, all drawings, the supports quantities and a saved plan.'],
    ]} />
  </>;
}

/** Panels as rows and steps as columns: the clearest view of what is built and what is not. */
function Panels({ u }: { u: Unit }) {
  const { go } = useApp(), nest = Object.fromEntries(u.nests.map((n) => [n.id, n])), items = (s: StageId) => Object.fromEntries((u.stages[s]?.items || []).map((i) => [i.id, i])) as Record<string, Item>, I = { stores: items('stores'), blast: items('blast'), cut: items('cut'), pproc: items('pproc'), sub: items('sub'), panel: items('panel') };
  const rows = u.part!.panels.map((p) => {
    const done = (l: (Item | undefined)[]) => ({ d: l.filter((i) => i?.state === 'done').length, n: l.length, hold: l.some((i) => i?.state === 'hold'), run: l.some((i) => i?.state === 'run') }), item = I.panel[p.id];
    const steps = [{ d: p.nests.filter((n) => nest[n]?.match !== 'short').length, n: p.nests.length, hold: false, run: false }, done(p.nests.map((n) => I.blast[n])), done(p.nests.map((n) => (nest[n]?.plate ? I.cut : I.pproc)[n])), done(p.subs.map((s) => I.sub[s]))];
    const short = p.nests.length - steps[0].d, state: Status = item?.state || 'wait'; return { p, steps, item, short, state };
  });
  const order: Record<string, number> = { hold: 0, run: 1, ready: 2, wait: 3, done: 4 };
  const cell = (x: { d: number; n: number; hold: boolean; run: boolean }, stage: StageId, first = false) => !x.n ? <span className="dim">None</span> : <button className={`step ${x.d === x.n ? 'done' : x.hold ? 'hold' : x.d || x.run ? 'run' : 'wait'}${first && x.d < x.n ? ' hold' : ''}`} onClick={() => first ? go('materials', { unit: u.u, show: x.d < x.n ? 'short' : 'all' }) : go('work', { unit: u.u, stage })}><i style={{ width: `${(x.d / x.n) * 100}%` }} /><span>{x.d} of {x.n}</span></button>;
  return <Table className="panels" cols={[{ t: 'Panel' }, { t: 'Weight', n: true }, { t: 'Material' }, { t: 'Blasted' }, { t: 'Parts cut' }, { t: 'Subassemblies' }, { t: 'Status' }]} rows={rows.sort((a, b) => order[a.state] - order[b.state] || b.steps[2].d / b.steps[2].n - a.steps[2].d / a.steps[2].n).map((r) => ({ key: r.p.id, cells: [<b>{r.p.id}</b>, `${num(r.p.kg / 1000, 1)} MT`, cell(r.steps[0], 'stores', true), cell(r.steps[1], 'blast'), cell(r.steps[2], 'cut'), cell(r.steps[3], 'sub'), r.state === 'wait' && r.short ? <Tag s="hold">{r.short} nests short</Tag> : <Tag s={r.state}>{r.state === 'ready' ? 'Can be built now' : r.state === 'done' ? 'Built' : r.state === 'wait' ? 'Waiting for parts' : undefined}</Tag>] }))} />;
}

function UnitPage({ u }: { u: Unit }) {
  const { m, set, params, planner, b, run, state } = useApp(), tab = (params.tab || 'build') as 'build' | 'dates' | 'needs', miss = m.missing.filter((x) => x.unit === u.u), got = state.recv[u.u]?.d || {}, i = m.units.indexOf(u), near = [m.units[i - 1], m.units[i + 1]];
  return <><Head title={`Unit ${u.u}`} text={<>Priority {u.priority}{u.date ? `, planned date ${date(u.date)}` : ''}{u.part ? `. ${num(u.mt, 1)} MT in ${plural(u.part.panels.length, 'panel')}` : ''}</>}><Link to="units" className="">All units</Link>{near[0] && <Link to="units" params={{ u: near[0].u }} className="">Previous</Link>}{near[1] && <Link to="units" params={{ u: near[1].u }} className="">Next</Link>}</Head>
    {u.part ? <>
      <section className="summary"><div><b className="huge">{pct(u.progress)}</b><span>built, {pct(u.planned)} planned by today</span></div><div><Bar value={u.progress} planned={u.planned} s={u.status === 'none' ? 'plain' : u.status} /><p><Tag s={u.status} /> {u.finished ? `Finished ${date(u.finished)}` : `Planned finish ${date(u.plannedFinish)}, expected ${date(u.expected)}`}</p></div></section>
      <section><LineMap units={[u]} unit={u.u} /></section></> : <Empty title="This unit has no part list yet"><p>Upload its part list to match plates, plan dates and create work.</p>{planner && <Link to="files" className="main">Go to files</Link>}</Empty>}
    <section><Tabs label="Unit details" value={tab} onChange={(t) => set({ tab: t })} list={[{ id: 'build', t: 'Panels' }, { id: 'dates', t: 'Dates' }, { id: 'needs', t: 'What it needs', n: u.checks.filter((c) => c.state === 'no' || c.state === 'part').length }]} />
      {tab === 'build' && (u.part ? <Panels u={u} /> : <p className="dim">Panels are read from the part list.</p>)}
      {tab === 'dates' && (u.part ? <StageGantt u={u} /> : <p className="dim">Dates are worked out from the part list.</p>)}
      {tab === 'needs' && <><ul className="checks">{u.checks.map((c) => <li key={c.id} className={c.state}><i>{c.state === 'ok' ? '✓' : c.state === 'na' ? '' : '!'}</i><b>{c.name}</b><span>{c.text}</span></li>)}</ul>
        {miss.length > 0 && <ul className="list wide">{miss.map((x, k) => <li key={k}><div><b>{x.title}</b><small>{x.detail}</small></div><MissingButton x={x} /></li>)}</ul>}
        {u.docs.length > 0 && <><div className="split"><h2>Documents</h2>{planner && u.docsIn < u.docs.length && <button onClick={() => run(() => b.patch('recv', u.u, { d: Object.fromEntries(u.docs.map(([d]) => [d, got[d] || today()])) }, `Marked all documents of unit ${u.u} received`), 'All documents marked received')}>Mark all received</button>}</div>
          <Table cols={[{ t: 'Document' }, { t: 'Number' }, { t: 'File' }, { t: 'Received' }]} rows={u.docs.map(([d, t]) => { const f = u.files.find((x) => x.doc === d); return { key: d, cells: [t || 'Document', d, f && b.drawingUrl(f.aid) ? <a href={b.drawingUrl(f.aid)} target="_blank" rel="noreferrer">Open</a> : '', f ? 'Yes, file uploaded' : planner ? <label className="tick"><input type="checkbox" checked={!!got[d]} onChange={(e) => run(() => b.patch('recv', u.u, { d: { [d]: e.target.checked ? today() : null } }, `${e.target.checked ? 'Marked' : 'Unmarked'} ${d} received`))} /> {got[d] ? date(got[d]) : 'Not yet'}</label> : got[d] ? date(got[d]) : 'Not yet'] }; })} /></>}</>}
    </section>
    <Logic rules={[
      ['Panels', 'Read from the assembly names in the part list. DK1/P2 is panel P2 of deck 1. BHD3 is bulkhead 3.'],
      ['Material, Blasted, Parts cut', 'Counted in nests. A nest belongs to every panel that has a part on it, so one nest can appear under several panels.'],
      ['Can be built now', 'All nests of the panel are cut or processed, and all its subassemblies are made.'],
      ['Percent built', 'Each stage counts by its planned working days. The mark on the bar is where the plan says the unit should be today.'],
      ['Dates', 'A stage starts when the stages before it are finished and a bay is free, and lasts its quantity divided by the daily norm.'],
    ]} />
  </>;
}
