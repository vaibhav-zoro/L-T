import type * as React from 'react';
import { useEffect, useState, type ReactNode } from 'react';
import { Provider, useApp, useTracker } from './store.tsx';
import { Dialog, Field } from './parts.tsx';
import type { Page } from '../core/types.ts';
import type { Backend } from './backend.ts';
import { Overview } from './pages/Overview.tsx';
import { Units } from './pages/Units.tsx';
import { MissingPage } from './pages/Missing.tsx';
import { Files } from './pages/Files.tsx';
import { Materials } from './pages/Materials.tsx';
import { Schedule } from './pages/Schedule.tsx';
import { Work } from './pages/Work.tsx';
import { Performance } from './pages/Performance.tsx';
import { Reports } from './pages/Reports.tsx';
import { Team } from './pages/Team.tsx';
import { Guide } from './pages/Guide.tsx';

const VIEW: Record<Page, () => ReactNode> = { overview: Overview, units: Units, missing: MissingPage, files: Files, materials: Materials, schedule: Schedule, work: Work, performance: Performance, reports: Reports, team: Team, guide: Guide };
const NAME: Record<Page, string> = { overview: 'Overview', units: 'Units', missing: 'Missing', files: 'Files', materials: 'Materials', schedule: 'Schedule', work: 'Work', performance: 'Performance', reports: 'Reports', team: 'Team', guide: 'Guide' };
const PLANNER: [string, Page[]][] = [['Project', ['overview', 'units', 'missing']], ['Prepare', ['files', 'materials', 'schedule', 'team']], ['Build', ['work']], ['Review', ['performance', 'reports']], ['Help', ['guide']]];
const STATION: [string, Page[]][] = [['My station', ['work', 'performance']], ['Project', ['overview', 'units', 'missing', 'materials', 'schedule']], ['Review', ['reports']], ['Help', ['guide']]];

export function App() {
  const { phase, ctx, dialog, closeDialog, note, api } = useTracker();
  if (phase.at === 'loading') return <div className="centre"><p>Loading the saved data</p></div>;
  if (phase.at === 'error') return <div className="centre"><h1>The app could not open</h1><p>{phase.text}</p><button className="main" onClick={() => location.reload()}>Try again</button></div>;
  if (phase.at === 'sign-in') return <SignIn first={phase.first} api={api!} />;
  return <Provider value={ctx!}><Shell />{dialog && <Dialog key={dialog.title} ask={dialog} close={closeDialog} />}<div className={`toast${note ? ' show' : ''}${note?.bad ? ' bad' : ''}`} role={note?.bad ? 'alert' : 'status'}>{note?.text}</div></Provider>;
}

function Shell() {
  const { page, m, planner, role, setRole, account, example, closeExample, b, go, busy, upload } = useApp(), View = VIEW[page], [drag, setDrag] = useState(false), groups = planner ? PLANNER : STATION;
  const viewing = account?.role === -1 && !example && !planner; // central planning looking at the app as another user
  const viewAs = <Field label="Viewing as"><select id="role" value={role} onChange={(e) => setRole(+e.target.value)}><option value={-1}>Central planning</option>{m.users.map((u, i) => <option key={i} value={i}>{u}</option>)}</select></Field>;
  useEffect(() => { document.title = page === 'overview' ? 'Fabrication tracker' : `${NAME[page]} - Fabrication tracker`; document.querySelector('nav.menu [aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [page]);
  const stop = m.missing.filter((x) => x.level === 'stop').length, ready = m.loaded.reduce((a, u) => a + Object.entries(u.stages).reduce((t, [id, s]) => t + (planner || m.assign[id as 'cut'] === role ? s.count.ready + s.count.hold : 0), 0), 0), match = m.loaded.reduce((a, u) => a + u.matchCount.suggested + u.matchCount.choose, 0);
  const badge: Partial<Record<Page, number>> = { missing: stop, work: ready, ...(planner ? { materials: match } : {}) }, tell: Partial<Record<Page, string>> = { missing: 'stop work', work: 'to do', materials: 'to confirm' };
  const canDrop = (e: React.DragEvent) => planner && [...e.dataTransfer.types].includes('Files');
  return <div className="shell" onDragOver={(e) => { if (canDrop(e)) { e.preventDefault(); setDrag(true); } }} onDragLeave={(e) => { if (!e.relatedTarget) setDrag(false); }} onDrop={(e) => { if (canDrop(e)) { e.preventDefault(); setDrag(false); upload([...e.dataTransfer.files]); } }}>
    <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')!.focus(); }}>Skip to the page</a>
    <aside><button className="brand" onClick={() => go(planner ? 'overview' : 'work')}><svg viewBox="0 0 40 24" aria-hidden="true"><path d="M5 18h8L25 6h10" /><circle cx="9" cy="18" r="4.5" /><circle cx="31" cy="6" r="4.5" /></svg>Fabrication tracker</button>
      <nav className="menu" aria-label="Pages">{groups.map(([t, list]) => <div key={t}><span>{t}</span>{list.map((p) => <button key={p} data-page={p} aria-current={p === page ? 'page' : undefined} onClick={() => go(p)}>{p === 'work' && !planner ? 'My work' : p === 'performance' && !planner ? 'My dashboard' : NAME[p]}{badge[p] ? <b className={p === 'missing' ? 'red' : ''} title={`${badge[p]} ${tell[p]}`}>{badge[p]! > 999 ? '999+' : badge[p]}</b> : null}</button>)}</div>)}</nav>
      <div className="person">{account && !example ? <><b>{account.name}</b>{account.role === -1 ? viewAs : <small>{m.users[account.role]}</small>}<button className="link" onClick={() => b.api!('POST', 'sign-out', {}).then(() => location.reload())}>Sign out</button></> : viewAs}<small className="saved" aria-live="polite">{example ? 'Example, not saved' : b.kind === 'browser' ? 'Not saved' : busy ? 'Saving' : 'All changes saved'}</small></div></aside>
    <main id="main" tabIndex={-1}>
      {example && <div className="banner"><span><b>This is an example with made-up data.</b> Try anything. Nothing is saved.</span><button onClick={closeExample}>Close the example</button></div>}
      {!example && b.kind === 'browser' && <div className="banner bad"><span><b>Nothing here is being saved.</b> The app is not connected to its server, so your data is lost when this tab closes.</span></div>}
      {viewing && <div className="banner"><span><b>You are viewing as {m.users[role]}.</b> This is the real project. Work you record here is saved under your own name.</span><button onClick={() => setRole(-1)}>Back to central planning</button></div>}
      <div className="page" key={`${page} ${role}`}><View /></div></main>
    {drag && <div className="dropzone"><b>Drop the files to add them</b></div>}
  </div>;
}

function SignIn({ first, api }: { first: boolean; api: NonNullable<Backend['api']> }) {
  const [f, setF] = useState({ name: '', username: '', password: '' }), [bad, setBad] = useState(''), [busy, setBusy] = useState(false), box = (k: keyof typeof f, type = 'text', auto = '') => <input id={k} type={type} autoComplete={auto} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />;
  const send = async () => { setBusy(true); setBad(''); try { await api('POST', first ? 'first-user' : 'sign-in', f); location.reload(); } catch (e) { setBad((e as Error).message); setBusy(false); } };
  return <div className="centre"><form onSubmit={(e) => { e.preventDefault(); send(); }}><h1>{first ? 'Set up the tracker' : 'Fabrication tracker'}</h1><p>{first ? 'Create the first account. It belongs to central planning, and can add accounts for everyone else.' : 'Sign in to go on.'}</p>
    {first && <Field label="Your name">{box('name', 'text', 'name')}</Field>}<Field label="User name">{box('username', 'text', 'username')}</Field><Field label="Password" hint={first ? 'At least 8 characters' : undefined}>{box('password', 'password', first ? 'new-password' : 'current-password')}</Field>
    {bad && <p className="note bad" role="alert">{bad}</p>}<button className="main big" disabled={busy}>{first ? 'Create account' : 'Sign in'}</button></form></div>;
}
