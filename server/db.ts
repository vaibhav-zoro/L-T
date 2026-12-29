// One SQLite file holds everything. Records are JSON, stored by collection and id.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { emptyState, MAIN, type Collection, type State } from '../src/core/types.ts';
import { merge } from '../src/core/actions.ts';

export interface User { id: number; username: string; name: string; role: number } // role -1 = central planning, 0..7 = station user
const WEEK = 7 * 864e5, hash = (t: string) => createHash('sha256').update(t).digest('hex');

export function openDb(dir: string) {
  mkdirSync(join(dir, 'drawings'), { recursive: true });
  const db = new DatabaseSync(join(dir, 'tracker.db'));
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS records (col TEXT, id TEXT, data TEXT NOT NULL, updated TEXT NOT NULL, PRIMARY KEY (col, id));
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE, name TEXT NOT NULL, role INTEGER NOT NULL, salt TEXT NOT NULL, pass TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    PRAGMA foreign_keys = ON;`);
  const get = db.prepare('SELECT data FROM records WHERE col = ? AND id = ?'), put = db.prepare('INSERT INTO records VALUES (?, ?, ?, ?) ON CONFLICT (col, id) DO UPDATE SET data = excluded.data, updated = excluded.updated'), del = db.prepare('DELETE FROM records WHERE col = ? AND id = ?'), all = db.prepare('SELECT col, id, data FROM records');
  const read = (col: Collection, id: string) => { const r = get.get(col, id) as { data: string } | undefined; return r ? JSON.parse(r.data) : null; };
  const set = (col: Collection, id: string, v: unknown) => { put.run(col, id, JSON.stringify(v), new Date().toISOString()); };
  const passHash = (p: string, salt: string) => scryptSync(p, salt, 64).toString('hex');

  return {
    close: () => db.close(),
    state(): State { const s = emptyState() as any; for (const r of all.all() as { col: string; id: string; data: string }[]) { const v = JSON.parse(r.data); if (r.col === 'main') s[r.id] = v; else s[r.col][r.id] = v; } return s; },
    set, patch: (col: Collection, id: string, v: object) => set(col, id, merge(read(col, id), v)), remove: (col: Collection, id: string) => { del.run(col, id); }, read,
    clear: () => { db.exec("DELETE FROM records"); },
    transaction<T>(f: () => T): T { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    isMain: (id: string) => (MAIN as string[]).includes(id),

    users: () => db.prepare('SELECT id, username, name, role FROM users ORDER BY role, name').all() as unknown as User[],
    addUser(username: string, name: string, role: number, password: string) { const salt = randomBytes(16).toString('hex'); db.prepare('INSERT INTO users (username, name, role, salt, pass) VALUES (?, ?, ?, ?, ?)').run(username, name, role, salt, passHash(password, salt)); },
    setPassword(id: number, password: string) { const salt = randomBytes(16).toString('hex'); db.prepare('UPDATE users SET salt = ?, pass = ? WHERE id = ?').run(salt, passHash(password, salt), id); db.prepare('DELETE FROM sessions WHERE user = ?').run(id); },
    removeUser(id: number) { db.prepare('DELETE FROM users WHERE id = ?').run(id); },
    checkPassword(username: string, password: string): User | null {
      const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as any, h = passHash(password, u?.salt || 'none'); // hash even for unknown names, so timing tells nothing
      return u && timingSafeEqual(Buffer.from(h), Buffer.from(u.pass)) ? { id: u.id, username: u.username, name: u.name, role: u.role } : null;
    },
    startSession(user: number) { const token = randomBytes(32).toString('hex'); db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now()); db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash(token), user, Date.now() + WEEK); return token; },
    session: (token: string) => (db.prepare('SELECT u.id, u.username, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user WHERE s.token = ? AND s.expires > ?').get(hash(token), Date.now()) as unknown as User) || null,
    endSession(token: string) { db.prepare('DELETE FROM sessions WHERE token = ?').run(hash(token)); },
  };
}
export type Db = ReturnType<typeof openDb>;
