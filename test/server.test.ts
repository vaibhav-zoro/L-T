// Sign-in and permissions, checked on a real server with an empty database.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { openDb } from '../server/db.ts';
import { createApp } from '../server/app.ts';

const dir = mkdtempSync(join(tmpdir(), 'tracker-')), db = openDb(dir), server = createApp(db, dir, join(dir, 'none')).listen(0); let base = '';
before(() => { base = `http://localhost:${(server.address() as AddressInfo).port}/api/`; }); after(() => { server.closeAllConnections(); server.close(); db.close(); rmSync(dir, { recursive: true }); });
const call = async (cookie: string, method: string, path: string, body?: unknown, own = true) => { const r = await fetch(base + path, { method, headers: { cookie, 'content-type': 'application/json', ...(own ? { 'X-Tracker': '1' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] || '', body: await r.json().catch(() => null) }; };

test('accounts, roles and permissions', async () => {
  assert.equal((await call('', 'GET', 'state')).status, 401);
  const boss = await call('', 'POST', 'first-user', { name: 'Planner', username: 'planner', password: 'long enough' }); assert.equal(boss.status, 200);
  assert.equal((await call('', 'POST', 'first-user', { name: 'X', username: 'x', password: 'long enough' })).status, 403, 'only one first account');
  assert.equal((await call(boss.cookie, 'POST', 'users', { name: 'Stores', username: 'stores', password: 'long enough', role: 0 })).status, 200);
  assert.ok((await call('', 'POST', 'sign-in', { username: 'stores', password: 'wrong' })).status >= 400);
  const man = await call('', 'POST', 'sign-in', { username: 'stores', password: 'long enough' }); assert.equal(man.status, 200);
  assert.equal((await call(man.cookie, 'PATCH', 'records/main/setup', { start: '2026-03-02' })).status, 403, 'a station cannot change the plan');
  assert.equal((await call(man.cookie, 'GET', 'users')).status, 403); assert.equal((await call(man.cookie, 'GET', 'state')).status, 200);
  assert.equal((await call(boss.cookie, 'PUT', 'records/main/setup', { data: { start: '2026-03-02' } })).status, 200); assert.equal((await call(man.cookie, 'POST', 'clear', {})).status, 403, 'a station cannot clear the data');
  assert.equal((await call(boss.cookie, 'POST', 'clear', {})).status, 200); const left = (await call(boss.cookie, 'GET', 'state')).body; assert.ok(!JSON.stringify(left).includes('2026-03-02'), 'the data is gone'); assert.equal((await call(boss.cookie, 'GET', 'users')).body.length, 2, 'accounts are kept');
  assert.equal((await call(boss.cookie, 'POST', 'sign-out', {}, false)).status, 403, 'a request from another site is refused');
});
