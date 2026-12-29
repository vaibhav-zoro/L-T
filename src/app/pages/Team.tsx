import { useEffect, useState } from 'react';
import { useApp } from '../store.tsx';
import type { Account } from '../backend.ts';
import { Field, Head, Input, Logic, Table } from '../parts.tsx';
import { STAGES, team } from '../../core/stages.ts';

export function Team() {
  const { m, b, run, ask, planner, example } = useApp(), setup = (v: object, log: string, ok?: string) => run(() => b.patch('main', 'setup', v, log), ok);
  const resize = (n: number) => { const t = team(n); ask({ title: `Change to ${n} users?`, body: <p>Names and stages are set again to the standard for {n} users: {t.users.join(', ')}. Recorded work is kept.</p>, ok: 'Change', onOk: () => setup({ users: t.users, assign: t.assign }, `Changed to ${n} users`, `Now ${n} users`) }); };
  return <><Head title="Team" text="Who uses the app, and which stages each user records." />
    <section><fieldset disabled={!planner}><div className="split"><h2>Users</h2><Field label="Number of users"><select id="team-size" value={m.users.length} onChange={(e) => resize(+e.target.value)}>{[6, 7, 8].map((n) => <option key={n} value={n}>{n} users</option>)}</select></Field></div>
      <div className="form">{m.users.map((u, i) => <Field key={i} label={`User ${i + 1}`}><Input id={`user-${i}`} maxLength={40} value={u} onSave={(v) => { const t = v.trim(); if (t) setup({ users: m.users.map((x, k) => k === i ? t : x) }, `Renamed user ${i + 1} to ${t}`, 'Name saved'); }} /></Field>)}</div>
      <h2>Stages</h2><Table cols={[{ t: 'Report row', w: '110px' }, { t: 'Stage' }, { t: 'Recorded by' }]} rows={STAGES.map((s) => ({ key: s.id, cells: [s.no, <b>{s.name}</b>, <select aria-label={`User for ${s.name}`} value={m.assign[s.id]} onChange={(e) => setup({ assign: { [s.id]: +e.target.value } }, `Gave ${s.name} to ${m.users[+e.target.value]}`)}>{m.users.map((u, i) => <option key={i} value={i}>{u}</option>)}</select>] }))} /></fieldset></section>
    {b.kind === 'server' && !example && <Accounts />}
    {planner && !example && <section><h2>Start again</h2><p className="dim">Removes every file, match, plan and work record for everyone. Accounts are kept.</p><button className="danger" onClick={() => ask({ title: 'Clear all data?', danger: true, ok: 'Clear everything', body: <><p>This cannot be undone.</p><Field label="Type CLEAR to confirm"><input name="word" autoComplete="off" /></Field></>, onOk: (f) => f.word.trim().toUpperCase() !== 'CLEAR' ? 'Type CLEAR to confirm.' : run(() => b.clear(), 'All data cleared') })}>Clear all data</button></section>}
    <Logic rules={[
      ['Users and stages', 'The stages follow the proposed report format. With 6 or 7 users, some users record more stages.'],
      ['What each user can do', 'Central planning uploads files, confirms plates, sets the plan and can record any stage. The other users record only their own stages and can read everything else.'],
      ['Sign-in', b.kind === 'server' ? 'Each person has an account with a password. The server checks the role on every change and stamps the time itself. Central planning can use "Viewing as" to see the app as any other user.' : 'In this view, "Viewing as" only changes what you see. It is not a password. The version on your own server has accounts.'],
    ]} />
  </>;
}
function Accounts() {
  const { b, m, run, ask, planner, account } = useApp(), [list, setList] = useState<Account[]>([]), api = b.api!, load = () => api('GET', 'users').then(setList).catch(() => {}); useEffect(() => { if (planner) load(); }, [planner]);
  const pass = <Field label="Password" hint="At least 8 characters"><input name="password" type="password" autoComplete="new-password" /></Field>, role = (r: number) => r === -1 ? 'Central planning' : m.users[r] || `User ${r + 1}`;
  const mine = () => ask({ title: 'Change your password', body: <><Field label="Current password"><input name="old" type="password" autoComplete="current-password" /></Field>{pass}</>, onOk: async (f) => { await api('POST', 'password', f); run(async () => {}, 'Password changed'); } });
  return <section><div className="split"><h2>Accounts</h2><div className="row"><button onClick={mine}>Change my password</button>{planner && <button className="main" onClick={() => ask({ title: 'Add an account', ok: 'Add', body: <div className="form"><Field label="Name"><input name="name" autoComplete="off" /></Field><Field label="User name for sign-in"><input name="username" autoComplete="off" /></Field><Field label="Role"><select name="role"><option value="-1">Central planning</option>{m.users.map((u, i) => <option key={i} value={i}>{u}</option>)}</select></Field>{pass}</div>, onOk: async (f) => { await api('POST', 'users', { ...f, role: +f.role }); await load(); run(async () => {}, 'Account added'); } })}>Add account</button>}</div></div>
    {planner && <Table cols={[{ t: 'Name' }, { t: 'User name' }, { t: 'Role' }, { t: '', n: true }]} rows={list.map((u) => ({ key: String(u.id), cells: [<b>{u.name}</b>, u.username, role(u.role), u.id === account?.id ? <small>You</small> : <span className="acts"><button onClick={() => ask({ title: `New password for ${u.name}`, body: pass, onOk: async (f) => { await api('POST', `users/${u.id}/password`, f); run(async () => {}, 'Password changed'); } })}>New password</button><button className="link" onClick={() => ask({ title: `Remove ${u.name}?`, danger: true, ok: 'Remove', body: <p>They can no longer sign in. Their recorded work is kept.</p>, onOk: async () => { await api('DELETE', `users/${u.id}`); await load(); } })}>Remove</button></span>] }))} />}</section>;
}
