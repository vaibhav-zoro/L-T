import { useEffect, useState } from 'react';
import { useApp } from '../store.tsx';
import { ago, Bar, date, Empty, Field, Head, Link, Logic, num, pct, plural, Table, Tabs, Tag, time, UnitSelect, useMore } from '../parts.tsx';
import type { Item, ItemState, StageId } from '../../core/types.ts';
import type { WorkRequest } from '../../core/actions.ts';
import { STAGE, STAGES } from '../../core/stages.ts';
import { items as words } from '../../core/insight.ts';

const REASONS = ['Machine breakdown', 'Crane not available', 'Material problem', 'Drawing query', 'Not enough people', 'Quality check'];
const TABS: [ItemState, string][] = [['ready', 'Ready'], ['run', 'In progress'], ['hold', 'On hold'], ['wait', 'Waiting'], ['done', 'Finished']];

export function Work() {
  const { m, b, params, set, role, planner, who, run, ask, busy } = useApp(), [picked, setPicked] = useState<string[]>([]), [q, setQ] = useState('');
  const mine = STAGES.filter((s) => planner || m.assign[s.id] === role), open = (s: StageId, k: ItemState, u?: string) => m.loaded.filter((x) => !u || x.u === u).reduce((a, x) => a + (x.stages[s]?.count[k] || 0), 0);
  // without a choice, open the first stage that has something to do, in priority order
  const first = m.loaded.flatMap((u) => mine.map((s) => ({ u: u.u, s: s.id, c: u.stages[s.id]?.count }))).find((x) => x.c && x.c.ready + x.c.run + x.c.hold) || null;
  const stage = mine.find((s) => s.id === params.stage) || STAGE[first?.s || mine[0]?.id || 'stores'], withWork = m.loaded.filter((u) => u.stages[stage.id]);
  const unit = m.byId[params.unit]?.stages[stage.id] ? m.byId[params.unit] : withWork.find((u) => { const c = u.stages[stage.id]!.count; return c.ready + c.run + c.hold > 0; }) || withWork[0], info = unit?.stages[stage.id];
  const tab = (TABS.find(([k]) => k === params.show)?.[0] || (info && TABS.find(([k]) => info.count[k])?.[0]) || 'ready') as ItemState, list = (info?.items || []).filter((i) => i.state === tab && (!q || `${i.label} ${i.sub}`.toLowerCase().includes(q.toLowerCase()))), key = `${stage.id}|${unit?.u}|${tab}`, { n, more } = useMore(list.length, 60, key + q);
  useEffect(() => setPicked([]), [key]); const chosen = list.filter((i) => picked.includes(i.id)).map((i) => i.id);
  if (!m.loaded.length) return <><Head title={planner ? 'Work' : 'My work'} /><Empty title="No work yet"><p>Work appears here when central planning has uploaded a unit part list.</p>{planner && <Link to="files" className="main">Go to files</Link>}</Empty></>;

  const send = (action: WorkRequest['action'], ids: string[], more: Partial<WorkRequest> = {}) => { const what = ids.length === 1 ? info!.items.find((i) => i.id === ids[0])!.label : plural(ids.length, 'item'); return run(() => b.work({ unit: unit!.u, stage: stage.id, ids, action, ...more }, m, who), { start: `${what} started`, finish: `${what} finished`, hold: `${what} put on hold`, resume: `${what} resumed`, undo: `${what} undone` }[action]).then((ok) => { if (ok) { setPicked([]); if (params.show && ids.length >= list.length) set({ show: '' }); } return ok; }); };
  const finish = (ids: string[]) => { const one = ids.length === 1 ? info!.items.find((i) => i.id === ids[0])! : null, cut = stage.id === 'cut' && one?.nest?.piece?.L; ask({ title: `Finish ${one ? one.label : words(ids.length, stage.id)}`, ok: 'Finish now', body: <FinishForm plate={cut ? one!.nest!.piece!.code : ''} many={stage.id === 'cut' && !one} />, onOk: (f) => { if (f.keep && !(+f.L > 0 && +f.W > 0)) return 'Enter the length and width of the offcut.'; return send('finish', ids, { note: f.note, ...(f.keep ? { offcut: { L: +f.L, W: +f.W } } : {}) }); } }); };
  const hold = (ids: string[]) => ask({ title: `Put ${ids.length === 1 ? info!.items.find((i) => i.id === ids[0])!.label : plural(ids.length, 'item')} on hold`, ok: 'Put on hold', body: <HoldForm />, onOk: (f) => { const why = [f.why, f.note?.trim()].filter(Boolean).join('. '); return why ? send('hold', ids, { note: why }) : 'Choose or enter a reason.'; } });
  const undo = (i: Item) => ask({ title: `Undo ${i.label}?`, ok: 'Undo', body: <p>{i.state === 'done' ? 'It goes back to In progress and its finish time is removed.' : 'It goes back to Ready and its start time is removed.'}</p>, onOk: () => send('undo', [i.id]) });
  const act = (i: Item) => tab === 'ready' ? <button className="main" disabled={busy} onClick={() => send('start', [i.id])}>Start</button> : tab === 'run' ? <><button className="main" onClick={() => finish([i.id])}>Finish</button><button onClick={() => hold([i.id])}>Hold</button><button className="link" onClick={() => undo(i)}>Undo</button></> : tab === 'hold' ? <button className="main" disabled={busy} onClick={() => send('resume', [i.id])}>Resume</button> : tab === 'done' ? <button className="link" onClick={() => undo(i)}>Undo</button> : null;
  const detail = (i: Item) => tab === 'ready' ? 'Can start now' : tab === 'run' ? `Started ${time(i.s)}, open for ${ago(i.s!)}` : tab === 'hold' ? i.h : tab === 'wait' ? i.why : `Finished ${time(i.f)}${i.by ? ` by ${i.by}` : ''}${i.r ? `. ${i.r}` : ''}`;
  const can = tab === 'ready' || tab === 'run' || tab === 'hold', bulk = { ready: 'Start', run: 'Finish', hold: 'Resume' }[tab as 'ready'];

  return <><Head title={planner ? 'Work' : 'My work'} text={planner ? 'Start and finish work for any station.' : `${who}. The date and time are recorded when you press a button.`} />
    <div className="workspace">
      <nav className="stages" aria-label="Stages">{mine.map((s) => { const r = open(s.id, 'ready'), g = open(s.id, 'run'), h = open(s.id, 'hold'), any = m.loaded.some((u) => u.stages[s.id]); return <button key={s.id} data-stage={s.id} aria-current={s.id === stage.id} disabled={!any} onClick={() => set({ stage: s.id, show: '', unit: '' })}><b>{s.name}</b><span>{!any ? 'No quantity' : [h && `${h} on hold`, r && `${r} ready`, g && `${g} in progress`].filter(Boolean).join(', ') || (m.loaded.every((u) => !u.stages[s.id] || u.stages[s.id]!.finished) ? 'Finished' : 'Waiting')}</span></button>; })}</nav>
      <div className="workpane">
        <div className="phone-only"><Field label="Stage"><select id="stage-select" value={stage.id} onChange={(e) => set({ stage: e.target.value, show: '', unit: '' })}>{mine.map((s) => <option key={s.id} value={s.id}>{s.name} ({open(s.id, 'ready') + open(s.id, 'run')})</option>)}</select></Field></div>
        {!info || !unit ? <Empty title={`No ${stage.name.toLowerCase()} to do`}><p>{['sup', 'pad', 'esup', 'epad'].includes(stage.id) ? 'Central planning enters supports and padeyes under Schedule.' : 'No loaded unit has work for this stage.'}</p></Empty> : <>
          <div className="split"><div><h2>{stage.name}</h2><p className="dim"><Tag s={info.status} /> {info.finished ? `Finished ${date(info.finished)}` : `Planned ${date(info.planned[0], false)} to ${date(info.planned[1])}`}{info.late ? `, ${plural(info.late, 'day')} ${info.finished ? 'late' : 'behind'}` : ''}</p></div><UnitSelect value={unit.u} units={withWork} onChange={(u) => set({ unit: u, show: '' })} /></div>
          <Bar value={info.share} s={info.status} /><p className="dim">{info.count.done} of {info.n} {stage.done}{stage.unit !== 'nests' && stage.unit !== 'lots' && info.qty > 0 ? `, ${num(info.share * info.qty)} of ${num(info.qty)} ${stage.unit}` : ''}</p>
          <div className="split"><Tabs label="Show" value={tab} onChange={(t) => set({ show: t, stage: stage.id, unit: unit.u })} list={TABS.map(([id, t]) => ({ id, t, n: info.count[id] }))} />{info.n > 8 && <Field label="Search"><input id="work-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} /></Field>}</div>
          {list.length ? <><Table className="jobs" cols={[...(can ? [{ t: <input type="checkbox" aria-label="Choose all" checked={chosen.length === list.length} onChange={(e) => setPicked(e.target.checked ? list.map((i) => i.id) : [])} />, w: '44px' }] : []), { t: 'Item' }, { t: tab === 'hold' ? 'Reason' : tab === 'wait' ? 'Waiting for' : 'Details' }, { t: '', n: true }]} rows={list.slice(0, n).map((i) => ({ key: i.id, cells: [...(can ? [<input type="checkbox" aria-label={`Choose ${i.label}`} checked={picked.includes(i.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, i.id] : picked.filter((x) => x !== i.id))} />] : []), <><b>{i.label}</b><small>{i.sub}</small></>, detail(i), <span className="acts">{act(i)}</span>] }))} />{more}</> : <p className="dim pad">{q ? 'Nothing matches the search.' : { ready: 'Nothing is ready to start.', run: 'Nothing is in progress.', hold: 'Nothing is on hold.', wait: 'Nothing is waiting.', done: 'Nothing is finished yet.' }[tab]}</p>}
          {can && chosen.length > 0 && <div className="sticky" role="region" aria-label="Chosen items"><b>{chosen.length} chosen</b><button className="main" disabled={busy} id="bulk" onClick={() => tab === 'run' ? finish(chosen) : send(tab === 'ready' ? 'start' : 'resume', chosen)}>{bulk} {chosen.length}</button>{tab === 'run' && <button onClick={() => hold(chosen)}>Hold</button>}<button className="link" onClick={() => setPicked([])}>Clear</button></div>}
        </>}
      </div>
    </div>
    <Logic rules={[
      ['Ready', stage.after.length ? `An item is ready when everything it is made from is finished in ${stage.after.map((s) => STAGE[s].name.toLowerCase()).join(', ')}.` : stage.id === 'stores' ? 'A nest is ready to issue when central planning has confirmed its plate or bar.' : 'This stage does not wait for another stage.'],
      ['Times', 'The app stamps the date, time and user when you press Start or Finish. They cannot be typed in.'],
      ['Order', 'Nests follow the priority sheet. Without one they follow their number, plates before profiles.'],
      ['Undo', 'A finished item can be undone until later work that uses it has started.'],
      ['Planned dates', `Quantity divided by the daily norm${m.norms[stage.id] ? ` of ${num(m.norms[stage.id])} ${stage.unit}` : ', or one day where there is no norm'}. The stage is late after its planned finish, or after its planned start if nothing has started.`],
      ...(stage.id === 'cut' ? [['Offcuts', 'A saved offcut gets the plate code with -C1, -C2 and so on. The app offers offcuts to later nests before new plates.'] as [string, string]] : []),
    ]} example={info && unit && `${stage.name} of unit ${unit.u} is ${pct(info.share)} done${m.norms[stage.id] ? `. ${num(info.qty)} ${stage.unit} ÷ ${num(m.norms[stage.id])} a day = ${num(info.qty / m.norms[stage.id])} working days` : ''}.`} />
  </>;
}
function FinishForm({ plate, many }: { plate: string; many: boolean }) {
  const [keep, setKeep] = useState(false);
  return <>{plate && <><label className="tick"><input type="checkbox" name="keep" id="keep-offcut" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep an offcut of {plate}</label>{keep && <div className="form"><Field label="Length (mm)"><input name="L" type="number" min="1" /></Field><Field label="Width (mm)"><input name="W" type="number" min="1" /></Field></div>}</>}{many && <p className="dim">To save an offcut, finish that nest on its own.</p>}<Field label="Remarks (optional)"><input name="note" maxLength={200} autoComplete="off" /></Field></>;
}
const HoldForm = () => <><div className="choices short" role="radiogroup" aria-label="Reason">{REASONS.map((r) => <label key={r}><input type="radio" name="why" value={r} /><span><b>{r}</b></span></label>)}</div><Field label="Details, or another reason"><input name="note" maxLength={200} autoComplete="off" /></Field></>;
