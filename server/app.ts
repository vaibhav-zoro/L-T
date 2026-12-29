// The web server: sign-in, records, work updates, drawings and live updates.
import express, { type NextFunction, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db, User } from './db.ts';
import { COLLECTIONS, type Collection } from '../src/core/types.ts';
import { today } from '../src/core/dates.ts';
import { buildModel } from '../src/core/model.ts';
import { recordWork, type WorkRequest } from '../src/core/actions.ts';
import { progressKey } from '../src/core/work.ts';

const TYPES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
class Refused extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
type Req = Request & { user: User };

export function createApp(db: Db, dir: string, dist: string) {
  const app = express(), listeners = new Set<Response>(), tries = new Map<string, { n: number; at: number }>();
  app.disable('x-powered-by'); app.set('trust proxy', process.env.TRUST_PROXY === '1');
  app.use((_q, r, next) => { r.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" }); next(); });
  // Requests that change data must say they come from this app. Other sites cannot send this header.
  app.use('/api', (q, _r, next) => { if (q.method !== 'GET' && q.get('X-Tracker') !== '1') throw new Refused(403, 'This request did not come from the app.'); next(); });
  app.use('/api', express.json({ limit: '4mb' }));

  const cookie = (q: Request) => (q.headers.cookie || '').match(/(?:^|;\s*)sid=([0-9a-f]{64})/)?.[1] || '';
  const signIn = (q: Request, r: Response, id: number) => { r.cookie('sid', db.startSession(id), { httpOnly: true, sameSite: 'lax', secure: q.secure, maxAge: 7 * 864e5, path: '/' }); };
  const user = (q: Request, _r: Response, next: NextFunction) => { const u = db.session(cookie(q)); if (!u) throw new Refused(401, 'Sign in first.'); (q as unknown as Req).user = u; next(); };
  const planner = (q: Request, _r: Response, next: NextFunction) => { if ((q as unknown as Req).user.role !== -1) throw new Refused(403, 'Only central planning can do this.'); next(); };
  const text = (v: unknown, name: string, max = 80) => { const s = String(v ?? '').trim(); if (!s || s.length > max) throw new Refused(400, `Enter ${name}.`); return s; };
  const password = (v: unknown) => { const s = String(v ?? ''); if (s.length < 8 || s.length > 200) throw new Refused(400, 'The password needs at least 8 characters.'); return s; };
  const roleNo = (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < -1 || n > 7) throw new Refused(400, 'Choose a role.'); return n; };
  const log = (u: User, x: string) => db.patch('log', `${today()}_${u.id}`, { e: { [randomUUID().slice(0, 13)]: { t: new Date().toISOString(), w: u.name, x: x.slice(0, 300) } } });
  const changed = () => { for (const r of listeners) r.write('data: changed\n\n'); };

  // ---------- sign-in
  app.get('/api/me', (q, r) => { r.json({ user: db.session(cookie(q)), first: !db.users().length }); });
  app.post('/api/first-user', (q, r) => {
    if (db.users().length) throw new Refused(403, 'The first account already exists. Sign in.');
    const username = text(q.body.username, 'a user name', 40); db.addUser(username, text(q.body.name, 'your name'), -1, password(q.body.password)); signIn(q, r, db.users()[0].id); r.json({ ok: true });
  });
  app.post('/api/sign-in', (q, r) => {
    const key = q.ip || '', t = tries.get(key), now = Date.now(); if (t && t.n >= 10 && now - t.at < 15 * 60e3) throw new Refused(429, 'Too many tries. Wait 15 minutes.');
    const u = db.checkPassword(String(q.body.username ?? '').trim(), String(q.body.password ?? '').slice(0, 200));
    if (!u) { if (tries.size > 5000) tries.clear(); tries.set(key, { n: t && now - t.at < 15 * 60e3 ? t.n + 1 : 1, at: now }); throw new Refused(401, 'The user name or password is not right.'); }
    tries.delete(key); signIn(q, r, u.id); r.json({ ok: true });
  });
  app.post('/api/sign-out', (q, r) => { db.endSession(cookie(q)); r.clearCookie('sid', { path: '/' }); r.json({ ok: true }); });
  app.use('/api', user);
  app.post('/api/password', (q, r) => { const u = (q as unknown as Req).user; if (!db.checkPassword(u.username, String(q.body.old ?? ''))) throw new Refused(400, 'The current password is not right.'); db.setPassword(u.id, password(q.body.password)); signIn(q, r, u.id); r.json({ ok: true }); });

  // ---------- reading
  app.get('/api/state', (_q, r) => { r.json(db.state()); });
  app.get('/api/events', (q, r) => { r.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' }); r.flushHeaders(); r.write(': open\n\n'); listeners.add(r); const beat = setInterval(() => r.write(': beat\n\n'), 25000); q.on('close', () => { clearInterval(beat); listeners.delete(r); }); });

  // ---------- recording work: any user, for their own stages
  app.post('/api/work', (q, r) => {
    const u = (q as unknown as Req).user, w = q.body as WorkRequest, now = new Date().toISOString();
    db.transaction(() => {
      const state = db.state(), m = buildModel(state, today()); if (u.role !== -1 && m.assign[w.stage] !== u.role) throw new Refused(403, 'This stage belongs to another user.');
      let res; try { res = recordWork(state, m, w, u.name, now, randomUUID().slice(0, 13)); } catch (e) { throw new Refused(409, (e as Error).message); }
      db.patch('progress', progressKey(w.unit, w.stage), { items: res.items }); if (res.offcut) db.set('offcuts', res.offcut.id, res.offcut); log(u, res.log);
      if (w.action === 'undo' && w.stage === 'cut') for (const o of Object.values(state.offcuts)) if (o.unit === w.unit && w.ids.includes(o.nest)) db.remove('offcuts', o.id);
    });
    changed(); r.json({ ok: true });
  });

  // ---------- everything else: central planning
  app.use('/api', planner);
  const target = (q: Request): [Collection, string] => { const col = String(q.params.col) as Collection, id = String(q.params.id); if (id.length > 80 || !(col === 'main' ? db.isMain(id) : COLLECTIONS.includes(col as never)) || ['progress', 'log'].includes(col)) throw new Refused(404, 'Unknown record.'); return [col, id]; };
  const body = (q: Request) => { const d = q.body?.data; if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Refused(400, 'There is nothing to save.'); return d; };
  const after = (q: Request, r: Response) => { const x = q.body?.log || q.query.log; if (x) log((q as unknown as Req).user, String(x)); changed(); r.json({ ok: true }); };
  app.put('/api/records/:col/:id', (q, r) => { db.set(...target(q), body(q)); after(q, r); });
  app.patch('/api/records/:col/:id', (q, r) => { db.patch(...target(q), body(q)); after(q, r); });
  app.delete('/api/records/:col/:id', (q, r) => { const [col, id] = target(q); if (col === 'drawings') { const d = db.read(col, id); if (d) rmSync(join(dir, 'drawings', String(d.aid).replace(/[^\w.-]/g, '')), { force: true }); } db.remove(col, id); after(q, r); });
  app.post('/api/clear', (q, r) => { for (const d of Object.values(db.state().drawings)) rmSync(join(dir, 'drawings', d.aid.replace(/[^\w.-]/g, '')), { force: true }); db.clear(); log((q as unknown as Req).user, 'Cleared all data'); changed(); r.json({ ok: true }); });

  app.post('/api/drawings', express.raw({ type: () => true, limit: '64mb' }), (q, r) => {
    const name = text(q.query.name, 'a file name', 200), ext = name.split('.').pop()!.toLowerCase(), data = q.body as Buffer; if (!TYPES[ext]) throw new Refused(400, 'Use PDF, PNG or JPG.');
    if (!Buffer.isBuffer(data)) throw new Refused(400, 'The file is empty.');
    const magic = ext === 'pdf' ? data.subarray(0, 1024).includes('%PDF') : ext === 'png' ? data[0] === 0x89 && data[1] === 0x50 : data[0] === 0xff && data[1] === 0xd8; if (!magic) throw new Refused(400, 'The file does not match its type.');
    const aid = `${randomUUID()}.${ext}`; writeFileSync(join(dir, 'drawings', aid), data); r.json({ aid });
  });

  app.get('/api/users', (_q, r) => { r.json(db.users()); });
  app.post('/api/users', (q, r) => { const username = text(q.body.username, 'a user name', 40); if (db.users().some((u) => u.username.toLowerCase() === username.toLowerCase())) throw new Refused(409, 'This user name is taken.'); db.addUser(username, text(q.body.name, 'a name'), roleNo(q.body.role), password(q.body.password)); log((q as unknown as Req).user, `Added the account ${username}`); r.json({ ok: true }); });
  app.post('/api/users/:id/password', (q, r) => { db.setPassword(Number(q.params.id), password(q.body.password)); r.json({ ok: true }); });
  app.delete('/api/users/:id', (q, r) => { const id = Number(q.params.id); if (id === (q as unknown as Req).user.id) throw new Refused(400, 'You cannot remove your own account.'); db.removeUser(id); r.json({ ok: true }); });
  app.use('/api', () => { throw new Refused(404, 'Not found.'); });

  // ---------- drawings and the screens
  app.get('/drawings/:file', user, (q, r) => { const f = String(q.params.file), p = join(dir, 'drawings', f), ext = f.split('.').pop()!; if (!/^[\w-]+\.\w+$/.test(f) || !existsSync(p)) throw new Refused(404, 'The drawing was not found.'); r.set({ 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=86400' }).send(readFileSync(p)); });
  app.use(express.static(dist, { index: 'index.html' }));
  app.use((e: any, _q: Request, r: Response, _n: NextFunction) => { const status = e.status || 500; if (status >= 500) console.error(e); r.status(status).json({ error: e instanceof Refused ? e.message : status === 413 ? 'The file is too large.' : 'Something went wrong. Try again.' }); });
  return app;
}
