import { useApp } from '../store.tsx';
import { ago, Link, Logic, num, pct, plural } from '../parts.tsx';
import { LineMap, Strip } from '../LineMap.tsx';
import { bottleneck, plannedShare } from '../../core/plan.ts';
import { jobsNow, projectShare, runningNow, type Job } from '../../core/insight.ts';
import { STAGE } from '../../core/stages.ts';
import type { Missing, Model } from '../../core/types.ts';
import { useStock } from '../stock.tsx';
import { matchRecord } from '../../core/stock.ts';
import { date } from '../parts.tsx';
import { UploadList } from './Files.tsx';

/** The button that does a job straight away. */
export function JobButton({ j }: { j: Job }) {
  const { go, planner, pick, b, m, run, role } = useApp(); if (j.who === -1 ? !planner : !planner && j.who !== role) return null;
  if (j.kind === 'files') return <button className="main" onClick={pick}>Choose files</button>;
  if (j.kind === 'confirm') return <button onClick={() => run(() => confirmAll(b, m, j.unit), `${plural(j.n, 'match', 'matches')} confirmed. Stores can issue them now`)}>Confirm all</button>;
  if (j.kind === 'choose') return <button onClick={() => go('materials', { unit: j.unit, show: 'choose' })}>Choose</button>;
  if (j.kind === 'plan') return <button onClick={() => go('schedule')}>Open</button>;
  return <button onClick={() => go('work', { unit: j.unit, stage: j.stage!, show: j.kind === 'hold' ? 'hold' : 'ready' })}>Open</button>;
}
export function confirmAll(b: ReturnType<typeof useApp>['b'], m: Model, unit: string) {
  const list = m.byId[unit].nests.filter((n) => n.match === 'suggested'); return b.patch('match', unit, { m: Object.fromEntries(list.map((n) => [n.id, matchRecord(n.piece!)])) }, `Confirmed ${plural(list.length, 'match', 'matches')} for unit ${unit}`);
}
export function MissingButton({ x }: { x: Missing }) {
  const { planner, go, pick } = useApp(), stock = useStock(); if (!planner) return null;
  if (x.shortage) return <button onClick={() => stock.add(x.shortage)}>{x.act}</button>;
  if (x.act === 'Upload') return <button onClick={pick}>{x.act}</button>;
  return <button onClick={() => go(x.to, { ...(x.unit ? { unit: x.unit } : {}), ...(x.group === 'Quantities' ? { tab: 'extra' } : {}), ...(x.act === 'Choose' ? { show: 'choose' } : {}), ...(x.act === 'Confirm' ? { show: 'suggested' } : {}) })}>{x.act}</button>;
}

export function Overview() {
  const { m, state, params, set, planner, pick, openExample, example, m: { loaded } } = useApp();
  if (!loaded.length) return <Start />;
  const unit = loaded.length === 1 ? loaded[0].u : m.byId[params.unit]?.part ? params.unit : '', units = unit ? [m.byId[unit]] : loaded, u = unit ? units[0] : null;
  const share = projectShare(units, 'progress'), slip = units.filter((x) => x.slip > 0 && !x.finished), hold = bottleneck(units);
  const jobs = jobsNow(state, m, units), running = runningNow(units), missing = m.missing.filter((x) => x.level !== 'optional' && x.group !== 'Decisions' && (!unit || !x.unit || x.unit === unit)), stop = missing.filter((x) => x.level === 'stop');
  const finished = units.filter((x) => x.finished).length, big = units.flatMap((x) => Object.entries(x.stages).map(([id, s]) => ({ id, s, x }))).filter((x) => x.s.share > 0).sort((a, b) => b.s.share * b.s.days - a.s.share * a.s.days)[0];
  return <>
    <UploadList />
    <section className="hero">
      <div className="hero-top"><div><h1>{finished === units.length ? `${u ? `Unit ${u.u}` : 'Every loaded unit'} is finished` : `${u ? `Unit ${u.u}` : plural(units.length, 'unit')} ${u ? 'is' : 'are'} ${pct(share).replace('<', 'less than ')} built`}</h1>
        <p>{u ? `${num(u.mt, 1)} MT in ${plural(u.part!.panels.length, 'panel')}. ` : ''}{u ? (u.finished ? `Finished on ${date(u.finished)}.` : `Expected finish ${date(u.expected)}, ${u.slip > 0 ? `${plural(u.slip, 'day')} after the plan` : 'on plan'}.`) : finished === units.length ? '' : slip.length ? `${plural(slip.length, 'unit')} will finish after the plan.` : 'All on plan.'}{hold && ` ${STAGE[hold.stage].name} is holding up the most work: ${plural(hold.n, 'item')}.`}</p></div>
        {loaded.length > 1 && <label className="field"><span>Show</span><select id="overview-unit" value={unit} onChange={(e) => set({ unit: e.target.value })}><option value="">All {loaded.length} loaded units</option>{loaded.map((x) => <option key={x.u} value={x.u}>Unit {x.u}</option>)}</select></label>}</div>
      <LineMap units={units} unit={unit} />
    </section>
    <div className="three">
      <section><h2>Being built <em>{running.length ? running.reduce((a, r) => a + r.n, 0) : ''}</em></h2>
        {running.length ? <ul className="list">{running.slice(0, 6).map((r) => <li key={r.unit + r.stage}><div><b>{r.title}</b><small>{units.length > 1 ? `Unit ${r.unit}. ` : ''}{r.names.slice(0, 2).join(', ')}{r.names.length > 2 ? ` and ${r.names.length - 2} more` : ''}. Open for {ago(r.since)}</small></div><Link to="work" params={{ unit: r.unit, stage: r.stage, show: 'run' }} className="">Open</Link></li>)}</ul> : <p className="dim">Nothing is in progress right now.</p>}</section>
      <section className="miss"><h2>Missing <em>{missing.length || ''}</em></h2>
        {missing.length ? <ul className="list">{missing.slice(0, 6).map((x, i) => <li key={i}><div><b>{x.title}</b><small>{x.unit && units.length > 1 ? `Unit ${x.unit}. ` : ''}{x.detail}</small></div><MissingButton x={x} /></li>)}</ul> : <p className="dim">Nothing is missing.</p>}{missing.length > 0 && <Link to="missing">See everything that is missing</Link>}</section>
      <section className="now"><h2>Can be done now <em>{jobs.length || ''}</em></h2>
        {jobs.length ? <ul className="list">{jobs.slice(0, 6).map((j, i) => <li key={i}><div><b>{j.title}</b><small>{units.length > 1 && j.unit ? `Unit ${j.unit}. ` : ''}{j.who === -1 ? 'Central planning' : m.users[j.who]}. {j.detail}</small></div><JobButton j={j} /></li>)}</ul> : <p className="dim">{finished === units.length ? 'All work is finished.' : 'Nothing can start until the missing items arrive.'}</p>}{jobs.length > 6 && <p className="dim">{jobs.length - 6} more on the Work page.</p>}</section>
    </div>
    <section><div className="split"><h2>All {m.units.length} units, in priority order</h2><Link to="units">Open the unit list</Link></div>
      <div className="tiles">{m.units.map((x) => <Link key={x.u} to="units" params={{ u: x.u }} className={`tile ${x.status}`}><b>{x.u}</b>{x.part ? <><Strip u={x} /><small>{pct(x.progress)}</small></> : <small>No part list</small>}</Link>)}</div></section>
    <Logic rules={[
      ['The line', 'Each stop is a stage of the report format. The line after a stop fills as that stage finishes. A stop is green when finished, blue in progress, yellow ready to start, red late or on hold, and white while it waits.'],
      ['Percent built', 'Each stage counts by its planned working days, so ten days of erection weigh more than one day in stores. Done share of the stage × its days, added up, divided by all days. Several units are averaged by weight.'],
      ['Expected finish', 'The work that is left, divided by the daily norms, starting today. A unit is on plan when this is not later than its planned finish.'],
      ['Being built', 'Items a station has started and not finished.'],
      ['Missing', 'Compared with what a unit needs: a part list, a plate or bar for every nest, confirmed matches, drawings, supports quantities and a saved plan. Items that stop work come first.'],
      ['Can be done now', 'An item is ready when every item it is made from is finished. A panel, for example, needs all its nests cut or processed and all its subassemblies made.'],
    ]} example={big && <>{STAGE[big.s.items[0].stage].name} of unit {big.x.u} is {pct(big.s.share)} done and has {num(big.s.days)} planned days, so it adds {num(big.s.share * big.s.days)} of the unit's {num(Object.values(big.x.stages).reduce((a, s) => a + s.days, 0))} days. Its planned share today is {pct(plannedShare(big.s, m.today))}. {stop.length ? `${plural(stop.length, 'missing item')} stop work.` : ''}</>} />
  </>;

  function Start() {
    const have: [string, string, boolean][] = [['Stock list', 'Plates and bars in the yard', !!state.stock], ['Fabrication file', 'Units, planned dates and documents', !!state.ifc], ['Unit part list', 'Parts, nests and panels of one unit', false], ['Report format', 'Daily norms (optional)', !!state.norms]];
    return <>
      <UploadList />
      <section className="hero"><div className="hero-top"><div><h1>Follow every unit from stores to erection</h1><p>Add your Excel files. The app matches plates to cutting nests, plans the dates and gives each station its work.</p>
        <div className="row">{planner && <button className="main big" onClick={pick}>Choose files</button>}{!example && <button className="big" onClick={openExample}>See an example</button>}</div></div></div><LineMap units={[]} /></section>
      <section><h2>Files to add</h2><ul className="needs">{have.map(([t, d, ok]) => <li key={t} className={ok ? 'done' : ''}><i>{ok ? '✓' : ''}</i><div><b>{t}</b><small>{ok ? 'Uploaded' : d}</small></div></li>)}</ul><p className="dim">You can select them all at once or drop them anywhere on this page. The app recognises each file by its headings.</p></section>
    </>;
  }
}
