import { useApp } from '../store.tsx';
import { date, Empty, Field, Head, Logic, num, pct, plural, Table as Grid, Tabs, time, UnitSelect, useMore } from '../parts.tsx';
import { delaysTable, missingTable, REPORTS, reportFile, stageTable, unitsTable, workTables, type ReportId, type Table } from '../../core/reports.ts';
import { addDays } from '../../core/dates.ts';

export function Reports() {
  const { m, state, b, run, params, set, planner, role } = useApp(), tab = (params.r || 'unit') as ReportId | 'log', unit = m.byId[params.unit]?.part ? m.byId[params.unit] : m.loaded[0], who = params.who === 'all' || (!params.who && planner) ? 'all' : Number(params.who ?? role), span = params.span || '7', from = span === 'all' ? '' : addDays(m.today, 1 - +span), info = REPORTS.find((r) => r.id === tab);
  const save = (id: ReportId | 'all') => { const name = id === 'all' ? 'All reports' : id === 'unit' ? `Unit ${unit.u} stages` : info!.name; run(() => b.saveFile(`${name} ${m.today}.xlsx`, reportFile(m, id, { units: id === 'all' ? m.loaded : [unit], who, from })), `${name} saved`); };
  const tables: Table[] = !m.loaded.length || tab === 'log' ? [] : tab === 'unit' ? [stageTable(m, unit)] : tab === 'units' ? [unitsTable(m)] : tab === 'work' ? workTables(m, who, from) : tab === 'delays' ? [delaysTable(m)] : [missingTable(m)];
  return <><Head title="Reports" text={info?.text || 'Everything that was changed, by whom and when.'}>{m.loaded.length > 0 && <><button onClick={() => save('all')}>Download all</button>{tab !== 'log' && <button className="main" id="download" onClick={() => save(tab)}>Download in Excel</button>}</>}</Head>
    <Tabs label="Report" value={tab} onChange={(r) => set({ r })} list={[...REPORTS.map((r) => ({ id: r.id as string, t: r.name })), { id: 'log', t: 'Activity log' }]} />
    {tab === 'log' ? <Log /> : !m.loaded.length ? <Empty title="No reports yet"><p>Reports fill in when a unit part list is uploaded.</p></Empty> : <>
      {(tab === 'unit' || tab === 'work') && <div className="row">{tab === 'unit' ? <UnitSelect value={unit.u} onChange={(u) => set({ unit: u })} /> : <><Field label="User"><select id="report-user" value={String(who)} onChange={(e) => set({ who: e.target.value })}><option value="all">All users</option>{m.users.map((u, i) => <option key={i} value={i}>{u}</option>)}</select></Field><Field label="Period"><select id="report-span" value={span} onChange={(e) => set({ span: e.target.value })}>{[['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['all', 'From the start']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field></>}</div>}
      {tables.map((t) => <ReportTable key={t.name} t={t} title={tables.length > 1} />)}</>}
    <Logic rules={tab === 'log' ? [['What is logged', `Uploads, matches, plans, starts, finishes, holds and undos. Each line keeps the time and the user.${state.log ? '' : ''}`]] : [
      ['Planned dates', state.plan ? `From the plan saved on ${time(state.plan.at)}.` : 'From the draft plan, because no plan is saved yet. They can still move.'],
      ['Actual dates', 'The start of the first item and the finish of the last item of the stage, from the recorded times.'],
      ['Workfront (X)', 'Weight of units whose drawings and material are available, or whose work has started.'],
      ['Cumulative (X-Y) and (Y)', 'Added up from the first unit down in priority order. Y is the weight of finished units, and X-Y is the workfront still to do.'],
      ['Days late', 'Calendar days after the planned finish. For a stage that has not started, days after the planned start.'],
      ['Work by user', 'Items finished in the period, plus everything still open.'],
    ]} />
  </>;
}
function ReportTable({ t, title }: { t: Table; title: boolean }) {
  const { n, more } = useMore(t.rows.length, 50, t.name + t.rows.length), show = (v: string | number | null | undefined, as?: string) => v == null || v === '' ? '' : as === 'date' ? date(String(v)) : as === 'time' ? time(String(v)) : as === 'percent' ? pct(+v) : as === 'number' && typeof v === 'number' ? num(v) : v;
  return <section>{title && <h2>{t.name}</h2>}{t.rows.length ? <div className="scroll"><Grid className="report" cols={t.cols.map((c) => ({ t: c.t, n: c.as === 'number' || c.as === 'percent' }))} rows={t.rows.slice(0, n).map((r, i) => ({ key: String(i), cells: r.map((v, k) => show(v, t.cols[k].as)) }))} /></div> : <p className="dim">Nothing to report.</p>}{more}<p className="dim">{plural(t.rows.length, 'row')}</p></section>;
}
function Log() {
  const { state } = useApp(), all = Object.values(state.log).flatMap((d) => Object.values(d.e || {})).filter((e) => !!e).sort((a, b) => (a!.t < b!.t ? 1 : -1)), { n, more } = useMore(all.length, 60);
  return <section>{all.length ? <Grid cols={[{ t: 'Time', w: '130px' }, { t: 'User', w: '220px' }, { t: 'What changed' }]} rows={all.slice(0, n).map((e, i) => ({ key: `${e!.t}${i}`, cells: [time(e!.t), e!.w, e!.x] }))} /> : <p className="dim">Nothing has been recorded yet.</p>}{more}</section>;
}
