// Where records live. Three homes with the same functions:
//  server    the app's own server and database
//  artifact  shared storage, when the app is opened as a claude.ai page
//  browser   this tab only, for trying things out
import { emptyState, MAIN, COLLECTIONS, type Collection, type Model, type State } from '../core/types.ts';
import { merge, recordWork, type WorkRequest } from '../core/actions.ts';
import { progressKey } from '../core/work.ts';
import { today } from '../core/dates.ts';

export interface Account { id: number; username: string; name: string; role: number }
export interface Backend {
  kind: 'server' | 'artifact' | 'browser';
  set(col: Collection, id: string, data: object, log?: string): Promise<void>;
  patch(col: Collection, id: string, data: object, log?: string): Promise<void>;
  remove(col: Collection, id: string, log?: string): Promise<void>;
  work(r: WorkRequest, m: Model, by: string): Promise<void>;
  clear(): Promise<void>;
  /** null when drawings cannot be uploaded here */
  upload: ((f: File) => Promise<string>) | null;
  drawingUrl(aid: string): string;
  saveFile(name: string, data: Uint8Array): Promise<void>;
  api?: (method: string, path: string, body?: unknown) => Promise<any>;
}
type Emit = (s: State) => void;
export type Phase = { at: 'loading' } | { at: 'sign-in'; first: boolean } | { at: 'ready'; user?: Account } | { at: 'error'; text: string };

const newId = () => crypto.randomUUID().slice(0, 13);
const put = (s: State, col: Collection, id: string, v: any): State => { if (col === 'main') return { ...s, [id]: v }; const c = { ...s[col] } as any; if (v) c[id] = v; else delete c[id]; return { ...s, [col]: c }; };
const at = (s: State, col: Collection, id: string): any => (col === 'main' ? (s as any)[id] : (s as any)[col][id]);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const browserSave = async (name: string, data: Uint8Array) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data as BlobPart], { type: XLSX })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };

/** Records work through set/patch, for homes without a server that checks it. */
async function localWork(b: Pick<Backend, 'set' | 'patch' | 'remove'>, s: State, r: WorkRequest, m: Model, by: string) {
  const res = recordWork(s, m, r, by, new Date().toISOString(), newId());
  await b.patch('progress', progressKey(r.unit, r.stage), { items: res.items }, res.log);
  if (res.offcut) await b.set('offcuts', res.offcut.id, res.offcut);
  if (r.action === 'undo' && r.stage === 'cut') for (const o of Object.values(s.offcuts)) if (o.unit === r.unit && r.ids.includes(o.nest)) await b.remove('offcuts', o.id);
}

/** Keeps everything in memory. Also used for the example. */
export function memoryBackend(first: State, emit: Emit, who: () => string, save = browserSave): Backend {
  let s = first; const go = (n: State) => { s = n; emit(s); };
  const log = (x?: string) => { if (x) s = put(s, 'log', today(), merge(s.log[today()], { e: { [newId()]: { t: new Date().toISOString(), w: who(), x } } })); };
  const b: Backend = {
    kind: 'browser', upload: null, drawingUrl: () => '', saveFile: save,
    async set(col, id, v, x) { log(x); go(put(s, col, id, structuredClone(v))); }, async patch(col, id, v, x) { log(x); go(put(s, col, id, merge(at(s, col, id), v))); }, async remove(col, id, x) { log(x); go(put(s, col, id, null)); },
    work: (r, m, by) => localWork(b, s, r, m, by), async clear() { go(emptyState()); },
  };
  emit(s); return b;
}

async function serverBackend(emit: Emit): Promise<{ phase: Phase; backend?: Backend } | null> {
  const api = async (method: string, path: string, body?: unknown) => {
    const raw = body instanceof Blob, r = await fetch('api/' + path, { method, headers: { ...(method === 'GET' ? {} : { 'X-Tracker': '1' }), ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...(raw ? { 'Content-Type': 'application/octet-stream' } : {}) }, body: raw ? body : body ? JSON.stringify(body) : undefined }).catch(() => { throw new Error('The server cannot be reached. Check your connection and try again.'); });
    const data = await r.json().catch(() => null); if (!r.ok) { if (r.status === 401 && path !== 'sign-in') location.reload(); throw new Error(data?.error || 'Something went wrong. Try again.'); } return data;
  };
  let me; try { const r = await fetch('api/me'); if (!r.ok || !r.headers.get('content-type')?.includes('json')) return null; me = await r.json(); } catch { return null; }
  if (!me.user) return { phase: { at: 'sign-in', first: me.first }, backend: { api } as Backend };
  let turn = 0; const load = async () => { const n = ++turn, s = await api('GET', 'state'); if (n === turn) emit(s); };
  await load(); const es = new EventSource('api/events'); es.onmessage = () => { load().catch(() => {}); }; let lost = false; es.onerror = () => { lost = true; }; es.onopen = () => { if (lost) { lost = false; load().catch(() => {}); } };
  const send = async (method: string, path: string, body?: unknown) => { await api(method, path, body); await load(); }, rec = (c: string, i: string) => `records/${c}/${encodeURIComponent(i)}`;
  return { phase: { at: 'ready', user: me.user }, backend: {
    kind: 'server', api, drawingUrl: (aid) => 'drawings/' + aid, saveFile: browserSave,
    set: (c, i, data, log) => send('PUT', rec(c, i), { data, log }), patch: (c, i, data, log) => send('PATCH', rec(c, i), { data, log }), remove: (c, i, log) => send('DELETE', rec(c, i), { log }),
    work: (r) => send('POST', 'work', r), clear: () => send('POST', 'clear', {}), upload: me.user.role === -1 ? async (f) => (await api('POST', 'drawings?name=' + encodeURIComponent(f.name), f)).aid : null,
  } };
}

async function artifactBackend(claude: any, emit: Emit, who: () => string): Promise<{ phase: Phase; backend?: Backend } | null> {
  const use = (n: string) => claude.use(n).catch(() => null), db = await use('db'); if (!db) return null;
  let s = emptyState(), shown = false; const chain: Record<string, Promise<any>> = {}, waiting = new Set<string>(['main', ...COLLECTIONS]);
  const [downloads, assets, user] = await Promise.all([use('downloads'), use('assets'), use('user')]), uid = user ? await user.id().catch(() => '') : '';
  const save = async (name: string, data: Uint8Array) => { if (!downloads) throw new Error('Downloads do not work in this view. Open the app in a browser.'); try { await downloads.save({ filename: name, data: new Blob([data as BlobPart], { type: XLSX }) }); } catch (e: any) { if (e?.code === 'declined') throw new Error('The download was cancelled.'); throw e; } };
  const words = (e: any): Error => new Error(({ invalid_argument: 'This could not be saved. You may have view-only access. Ask the owner for Contributor access.', permission_denied: 'You can look but not change anything. Ask the owner for Contributor access.', quota_exceeded: 'Storage is full. Remove units you no longer need.', resource_exhausted: 'Too many updates at once. Wait a moment and try again.', unavailable: 'The connection was lost. Try again.', revoked: 'The connection was lost. Reload the page.', not_granted: 'The connection was lost. Reload the page.' } as Record<string, string>)[e?.code] || e?.message || 'It could not be saved. Try again.');
  // one write at a time for each record, tried again once when the connection drops
  const queue = (path: string, f: () => Promise<any>) => { const run = async () => { try { return await f(); } catch (e: any) { if (e?.code !== 'unavailable') throw words(e); await new Promise((r) => setTimeout(r, 700)); try { return await f(); } catch (e2) { throw words(e2); } } }; return (chain[path] = (chain[path] || Promise.resolve()).catch(() => {}).then(run)); };
  const patch = (col: string, id: string, v: object) => queue(`${col}/${id}`, async () => { const d = db.doc(`${col}/${id}`); try { await d.update(v); } catch (e: any) { if (e?.code !== 'invalid_argument') throw e; const g = await d.get(); if (g.exists) throw e; await d.set(v); } });
  const log = (x?: string) => { if (x) patch('log', `${today()}_${uid || 'x'}`.replace(/[^\w-]/g, ''), { e: { [newId().replace(/-/g, '')]: { t: new Date().toISOString(), w: who(), x, ...(uid ? { u: uid } : {}) } } }).catch(() => {}); };
  const remove = (c: string, i: string) => queue(`${c}/${i}`, () => db.doc(`${c}/${i}`).delete());
  const b: Backend = {
    kind: 'artifact', drawingUrl: (aid) => '/_blob/' + aid, saveFile: save, upload: assets ? async (f) => (await assets.upload(f.type ? f : new Blob([f], { type: /pdf$/i.test(f.name) ? 'application/pdf' : /png$/i.test(f.name) ? 'image/png' : 'image/jpeg' }))).id : null,
    async set(c, i, v, x) { await queue(`${c}/${i}`, () => db.doc(`${c}/${i}`).set(v)); log(x); }, async patch(c, i, v, x) { await patch(c, i, v); log(x); },
    async remove(c, i, x) { if (c === 'drawings' && assets && s.drawings[i]) await assets.delete(s.drawings[i].aid).catch(() => {}); await remove(c, i); log(x); },
    work: (r, m, by) => localWork(b, s, r, m, by),
    async clear() { for (const d of Object.values(s.drawings)) await assets?.delete(d.aid).catch(() => {}); for (const c of COLLECTIONS) for (const i of Object.keys(s[c])) await remove(c, i); for (const i of MAIN) if (s[i]) await remove('main', i); },
  };
  await new Promise<void>((ok, no) => {
    const slow = setTimeout(() => no(new Error('The saved data did not load. Check your connection and reload.')), 25000);
    for (const col of [...waiting] as Collection[]) db.collection(col).onSnapshot((snap: any) => {
      let n = col === 'main' ? { ...s, ...Object.fromEntries(MAIN.map((k) => [k, null])) } as State : { ...s, [col]: {} } as State; for (const d of snap.docs) if (d.exists) n = put(n, col, d.id, structuredClone(d.data())); s = n;
      if (!snap.metadata?.fromCache) { waiting.delete(col); if (!waiting.size && !shown) { shown = true; clearTimeout(slow); ok(); } } if (shown) emit(s);
    }, (e: any) => { clearTimeout(slow); no(words(e)); });
  });
  emit(s); return { phase: { at: 'ready' }, backend: b };
}

export async function connect(emit: Emit, who: () => string): Promise<{ phase: Phase; backend?: Backend }> {
  const claude = (window as any).claude;
  try {
    const found = claude?.use ? await artifactBackend(claude, emit, who) : await serverBackend(emit); if (found) return found;
  } catch (e) { return { phase: { at: 'error', text: (e as Error).message } }; }
  return { phase: { at: 'ready' }, backend: memoryBackend(emptyState(), emit, who) };
}
