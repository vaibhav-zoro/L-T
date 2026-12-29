import { useApp } from '../store.tsx';
import { Empty, Figures, Head, Link, Logic, Table, Tabs, Tag, useMore } from '../parts.tsx';
import { MissingButton } from './Overview.tsx';
import { reportFile } from '../../core/reports.ts';
import { useState } from 'react';

export function MissingPage() {
  const { m, b, run } = useApp(), [group, setGroup] = useState('all'), groups = [...new Set(m.missing.map((x) => x.group))], list = m.missing.filter((x) => group === 'all' || x.group === group), n = (l: string) => m.missing.filter((x) => x.level === l).length, full = m.loaded.filter((u) => u.checks.every((c) => c.state === 'ok')).length;
  const units = useMore(m.units.length, 15);
  return <><Head title="What is missing" text="Everything the project still needs, with what stops work first.">{m.missing.length > 0 && <button onClick={() => run(() => b.saveFile(`Missing items ${m.today}.xlsx`, reportFile(m, 'missing', { units: [], who: 'all', from: '' })), 'Missing list saved')}>Download in Excel</button>}</Head>
    <Figures list={[{ t: 'Stop work', v: n('stop'), d: 'Fix these first', s: n('stop') ? 'late' : 'done' }, { t: 'Needed soon', v: n('soon'), d: 'Before the units can finish' }, { t: 'Optional', v: n('optional'), d: 'The app works without them' }, { t: 'Units with everything', v: `${full} of ${m.units.length}`, d: 'Can go through to the end' }]} />
    {m.missing.length ? <section><Tabs label="Type of missing item" value={group} onChange={setGroup} list={[{ id: 'all', t: 'All', n: m.missing.length }, ...groups.map((g) => ({ id: g, t: g, n: m.missing.filter((x) => x.group === g).length }))]} />
      <Table cols={[{ t: 'Missing' }, { t: 'Unit' }, { t: 'Effect' }, { t: '', n: true }]} rows={list.map((x, i) => ({ key: `${group}${i}`, cells: [<><b>{x.title}</b><small>{x.detail}</small></>, x.unit ? <Link to="units" params={{ u: x.unit }}>{x.unit}</Link> : 'All', <Tag s={x.level === 'stop' ? 'late' : x.level === 'soon' ? 'ready' : 'plain'}>{{ stop: 'Stops work', soon: 'Needed soon', optional: 'Optional' }[x.level]}</Tag>, <MissingButton x={x} />] }))} /></section> : <Empty title="Nothing is missing"><p>Every loaded unit has what it needs.</p></Empty>}
    {m.units.length > 0 && <section><h2>What each unit has</h2><Table className="has" cols={[{ t: 'Unit' }, ...m.units[0].checks.map((c) => ({ t: c.name }))]} rows={m.units.slice(0, units.n).map((u) => ({ key: u.u, cells: [<Link to="units" params={{ u: u.u, tab: 'needs' }}>{u.u}</Link>, ...u.checks.map((c) => <span className={`has-${c.state}`} title={c.text}>{c.state === 'na' ? '' : c.brief}</span>)] }))} />{units.more}</section>}
    <Logic rules={[
      ['Stops work', 'A nest without a plate or bar, a match that is not confirmed, or a needed file. The stations cannot go on without it.'],
      ['Material shortage', 'Nests are taken in priority order. Each takes the smallest free plate of the same thickness and an allowed grade that its largest part fits on and that has enough area for all its parts. An earlier pick moves to another plate when that covers one more nest. Nests left without a plate are counted by material.'],
      ['Needed soon', 'Drawings are compared with the document list in the fabrication file. Supports and padeyes are not in the part list, so someone has to enter them.'],
      ['Units with everything', 'All six columns of the table below are complete.'],
    ]} example={m.loaded[0] && `Unit ${m.loaded[0].u} has ${m.loaded[0].nests.length} nests. ${m.loaded[0].nests.length - m.loaded[0].matchCount.short} have stock and ${m.loaded[0].matchCount.short} do not.`} />
  </>;
}
