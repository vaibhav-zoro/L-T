import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store.tsx';
import { ago, Bar, date, Empty, Figures, Head, Link, Logic, num, pct, plural, Table, Tabs, Tag } from '../parts.tsx';
import { delays, progressCurve, projectShare, stageSummary, statusText, userSummary, type StageSummary } from '../../core/insight.ts';
import { STAGE, STAGES } from '../../core/stages.ts';
import { daysBetween } from '../../core/dates.ts';

export function Performance() {
  const { m, params, set, planner, role } = useApp(), who = params.who ?? (planner ? 'all' : String(role)); if (!m.loaded.length) return <><Head title="Performance" /><Empty title="Nothing to measure yet"><p>Dashboards fill in when a unit part list is uploaded and work starts.</p></Empty></>;
  return <><Head title={who === 'all' ? 'Performance' : m.users[+who]} text={who === 'all' ? 'The whole project against the plan.' : m.loaded.length ? STAGES.filter((s) => m.assign[s.id] === +who).map((s) => s.name).join(', ') : ''} />
    <Tabs label="Dashboard of" value={who} onChange={(w) => set({ who: w })} list={[{ id: 'all', t: 'Overall' }, ...m.users.map((u, i) => ({ id: String(i), t: u }))]} />{who === 'all' ? <Overall /> : <OneUser who={+who} key={who} />}</>;
}
function Overall() {
  const { m, set } = useApp(), share = projectShare(m.loaded, 'progress'), planned = projectShare(m.loaded, 'planned'), late = delays(m), now = late.filter((d) => !d.info.finished), users = m.users.map((_, i) => userSummary(m, i)), stages = STAGES.map((s) => stageSummary(m, s.id)).filter((s) => s.n), today = stages.reduce((a, s) => a + s.output[s.output.length - 1].n, 0), done = m.units.filter((u) => u.finished);
  return <><Figures list={[{ t: 'Built', v: pct(share), d: `${pct(planned)} planned by today`, s: planned - share > 0.02 ? 'late' : 'done' }, { t: 'Units finished', v: `${done.length} of ${m.units.length}`, d: `${num(done.reduce((a, u) => a + u.mt, 0), 0)} MT` }, { t: 'Finished today', v: today, d: 'items, all stations' }, { t: 'Late or on hold', v: now.length, d: 'stages', s: now.length ? 'late' : 'done' }]} />
    <section><h2>Progress over time</h2><Curve /></section>
    <section><h2>Users</h2><Table cols={[{ t: 'User' }, { t: 'Done against plan', w: '34%' }, { t: 'Ready', n: true }, { t: 'In progress', n: true }, { t: 'On hold', n: true }, { t: 'Finished today', n: true }, { t: 'Late stages', n: true }]} rows={users.map((u) => ({ key: String(u.who), cells: [<button className="link" onClick={() => set({ who: String(u.who) })}>{u.name}</button>, u.n ? <span className="barline"><Bar value={u.share} planned={u.planned} s={u.late ? 'late' : u.share >= 1 ? 'done' : 'run'} /><small>{pct(u.share)} done, {pct(u.planned)} planned</small></span> : 'No work', u.ready, u.run, u.hold, u.today, u.late] }))} /></section>
    <section><h2>Stages</h2><Table cols={[{ t: 'Stage' }, { t: 'Done against plan', w: '34%' }, { t: 'Finished' }, { t: 'Quantity' }, { t: 'Norm a day' }, { t: 'Average time', n: true }]} rows={stages.map((s) => ({ key: s.id, cells: [<Link to="work" params={{ stage: s.id }}>{STAGE[s.id].name}</Link>, <span className="barline"><Bar value={s.share} planned={s.planned} s={s.late.length ? 'late' : s.share >= 1 ? 'done' : 'run'} /><small>{pct(s.share)} done, {pct(s.planned)} planned</small></span>, `${s.count.done} of ${s.n}`, `${num(s.doneQty)} of ${num(s.qty)} ${STAGE[s.id].unit}`, s.norm ? `${num(s.norm)} ${STAGE[s.id].unit}` : '', s.hours >= 0.05 ? `${num(s.hours, 1)} h` : ''] }))} /></section>
    <section><h2>Late or on hold <em>{now.length || ''}</em></h2><Late list={now} /></section>
    <Logic rules={[
      ['Built', 'Each stage counts by its planned working days, and each unit by its weight.'],
      ['Planned by today', 'The same sum, with the work of each stage spread evenly between its planned start and finish.'],
      ['Progress over time', 'For each past day, the work whose finish time is on or before that day. The planned line runs to the last planned finish.'],
      ['Done against plan', 'The bar is what is finished. The mark is where the plan says it should be today. A user with several stages gets their average.'],
      ['Late', 'Not finished after the planned finish, or not started after the planned start.'],
      ['Average time', 'From Start to Finish of each item, counting every hour of the day.'],
    ]} example={`${pct(share)} is built and ${pct(planned)} was planned by ${date(m.today)}, a difference of ${Math.abs(Math.round((planned - share) * 100))} points.`} /></>;
}
function Late({ list }: { list: ReturnType<typeof delays> }) { const { m } = useApp(); return list.length ? <Table cols={[{ t: 'Unit' }, { t: 'Stage' }, { t: 'Status' }, { t: 'Behind', n: true }, { t: 'Reason' }]} rows={list.map((d) => ({ key: d.unit + d.stage, cells: [d.unit, <><Link to="work" params={{ unit: d.unit, stage: d.stage }}>{STAGE[d.stage].name}</Link><small>{m.users[d.who]}</small></>, <Tag s={d.info.status}>{statusText(d.info)}</Tag>, d.days ? plural(d.days, 'day') : '', d.why] }))} /> : <p className="dim">Nothing is late or on hold.</p>; }

function OneUser({ who }: { who: number }) {
  const { m } = useApp(), u = userSummary(m, who), late = delays(m).filter((d) => d.who === who && !d.info.finished), open = u.stages.flatMap((s) => s.items.filter((i) => i.state === 'run' || i.state === 'hold')).sort((a, b) => ((a.s || '') < (b.s || '') ? -1 : 1)), name = (k: string) => k === '-1' ? 'Central planning' : m.users[+k], waits = (o: Record<number, number>, none: string) => Object.keys(o).length ? <ul className="list">{Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => <li key={k}><b>{name(k)}</b><span>{plural(n, 'item')}</span></li>)}</ul> : <p className="dim">{none}</p>;
  if (!u.n) return <Empty title="No work for this user yet"><p>Stages are given to users under Team.</p></Empty>;
  const s = u.stages[0];
  return <><Figures list={[{ t: 'Ready to start', v: u.ready, d: <Link to="work" params={{ stage: (u.stages.find((x) => x.count.ready) || s).id }}>Open the work list</Link>, s: u.ready ? 'ready' : undefined }, { t: 'In progress', v: u.run, d: open[0]?.s ? `Oldest open for ${ago(open[0].s)}` : 'Nothing open' }, { t: 'On hold', v: u.hold, d: 'with a reason', s: u.hold ? 'late' : undefined }, { t: 'Finished today', v: u.today, d: `${u.done} of ${u.n} in total` }, { t: 'Done', v: pct(u.share), d: `${pct(u.planned)} planned by today`, s: u.late ? 'late' : 'done' }]} />
    <div className="cards">{u.stages.map((x) => <section key={x.id}><div className="split"><h2>{STAGE[x.id].name}</h2><b>{pct(x.share)}</b></div><Bar value={x.share} planned={x.planned} s={x.late.length ? 'late' : x.share >= 1 ? 'done' : 'run'} /><p className="dim">{x.count.done} of {x.n} {STAGE[x.id].done}, {num(x.doneQty)} of {num(x.qty)} {STAGE[x.id].unit}{x.hours >= 0.05 ? `. Average ${num(x.hours, 1)} hours each` : ''}</p><Output s={x} /></section>)}</div>
    <div className="three two"><section><h2>You wait for</h2>{waits(u.waitsFor, 'Nobody. All your open work can go on.')}</section><section><h2>Waiting for you</h2>{waits(u.waitedBy, 'Nobody is waiting for you.')}</section></div>
    <section><h2>Late or on hold <em>{late.length || ''}</em></h2><Late list={late} /></section>
    {open.length > 0 && <section><h2>Open work, oldest first</h2><Table cols={[{ t: 'Item' }, { t: 'Unit' }, { t: 'Stage' }, { t: 'Open for' }, { t: 'Status' }]} rows={open.slice(0, 20).map((i) => ({ key: i.stage + i.unit + i.id, cells: [<b>{i.label}</b>, i.unit, STAGE[i.stage].name, i.s ? ago(i.s) : '', i.state === 'hold' ? <><Tag s="hold" /> <small>{i.h}</small></> : <Tag s="run" />] }))} /></section>}
    <Logic rules={[
      ['Done', 'By quantity where the stage has one, such as area, length or weight. Otherwise by number of items. With several stages, their average.'],
      ['Output', 'The quantity finished on each of the last 14 days. The dashed line is the daily norm times the number of bays.'],
      ['You wait for', 'Your items that cannot start, counted by the user whose stage holds each one back.'],
      ['Waiting for you', 'Items of other users that your unfinished work holds back.'],
      ['Finished today', 'Items with a finish time today.'],
    ]} example={`${STAGE[s.id].name} finished ${num(s.doneQty)} of ${num(s.qty)} ${STAGE[s.id].unit}, which is ${pct(s.share)}.${s.norm ? ` At the norm of ${num(s.norm)} a day, the rest takes ${num((s.qty - s.doneQty) / s.norm, 1)} working days.` : ''}`} /></>;
}
function Output({ s }: { s: StageSummary }) {
  const unit = STAGE[s.id].unit, max = Math.max(...s.output.map((o) => o.q), 0), top = Math.max(max, s.norm && max > s.norm / 5 ? s.norm : 0) || 1, line = s.norm > 0 && s.norm <= top;
  return <figure className="output"><figcaption>Output, last 14 days{s.norm ? `. Norm ${num(s.norm)} ${unit} a day` : ''}</figcaption><div>{line && <hr style={{ bottom: `${(s.norm / top) * 100}%` }} />}{s.output.map((o) => <span key={o.day} title={`${date(o.day)}: ${num(o.q)} ${unit}, ${plural(o.n, 'item')}`}><i style={{ height: `${(o.q / top) * 100}%` }} /></span>)}</div><p><small>{date(s.output[0].day, false)}</small>{max > 0 && <small>Best day {num(max)} {unit}</small>}<small>Today</small></p></figure>;
}
function Curve() {
  const { m } = useApp(), box = useRef<HTMLDivElement>(null), [w, setW] = useState(800), [at, setAt] = useState<number | null>(null), c = progressCurve(m); useEffect(() => { const o = new ResizeObserver(([e]) => setW(e.contentRect.width)); o.observe(box.current!); return () => o.disconnect(); }, []);
  const H = 280, L = 44, R = 16, T = 16, B = 30, span = Math.max(1, daysBetween(c[c.length - 1].day, c[0].day)), x = (d: string) => L + (daysBetween(d, c[0].day) / span) * (w - L - R), y = (v: number) => T + (1 - v) * (H - T - B), path = (k: 'planned' | 'actual') => c.filter((p) => p[k] != null).map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)} ${y(p[k]!).toFixed(1)}`).join(''), now = c.filter((p) => p.actual != null).pop()!, tip = at != null ? c[at] : null, half = c[Math.floor(c.length * 0.62)];
  return <div className="curve" ref={box} onPointerLeave={() => setAt(null)} onPointerMove={(e) => { const px = e.clientX - box.current!.getBoundingClientRect().left; let best = 0; c.forEach((p, i) => { if (Math.abs(x(p.day) - px) < Math.abs(x(c[best].day) - px)) best = i; }); setAt(best); }}>
    <svg width={w} height={H} role="img" aria-label={`Planned and actual progress. ${pct(now.actual!)} built today, ${pct(now.planned)} planned`}>
      {[0, 0.25, 0.5, 0.75, 1].map((v) => <g key={v}><path d={`M${L} ${y(v)}H${w - R}`} className="grid" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v * 100}%</text></g>)}
      <text x={L} y={H - 8}>{date(c[0].day, false)}</text><text x={w - R} y={H - 8} textAnchor="end">{date(c[c.length - 1].day)}</text>
      <path d={`M${x(m.today)} ${T}V${H - B}`} className="today" /><text x={x(m.today) + 6} y={T + 10}>Today</text>
      <path d={path('planned')} className="planned" /><path d={path('actual')} className="actual" /><circle cx={x(now.day)} cy={y(now.actual!)} r="6" className="dot" />
      <text x={x(half.day) - 10} y={y(half.planned) - 10} textAnchor="end" className="word">Planned</text><text x={x(now.day) + 12} y={y(now.actual!) - 12} className="word">Built {pct(now.actual!)}</text>
      {tip && <path d={`M${x(tip.day)} ${T}V${H - B}`} className="cross" />}
    </svg>{tip && <div className="tip" style={{ left: Math.min(Math.max(8, x(tip.day) + 12), w - 170) }}><b>{date(tip.day)}</b><span>Planned {pct(tip.planned)}</span>{tip.actual != null && <span>Built {pct(tip.actual)}</span>}</div>}</div>;
}
