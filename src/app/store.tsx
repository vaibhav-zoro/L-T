// What the screens share: the data, who is using the app, moving between pages, messages and dialogs.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { emptyState, type Model, type Page, type State } from '../core/types.ts';
import { buildModel } from '../core/model.ts';
import { today } from '../core/dates.ts';
import { exampleState } from '../core/example.ts';
import { connect, memoryBackend, type Account, type Backend, type Phase } from './backend.ts';

export type Params = Record<string, string>;
export interface Ask { title: string; body?: ReactNode; ok?: string; danger?: boolean; onOk: (form: Record<string, string>) => unknown }
export interface Ctx {
  state: State; m: Model; b: Backend; account?: Account; example: boolean;
  role: number; setRole(r: number): void; planner: boolean; who: string;
  page: Page; params: Params; go(p: Page, params?: Params): void; set(params: Params): void;
  /** Runs a change and tells the user how it went. Resolves true when it worked. */
  run(job: () => Promise<unknown>, done?: string): Promise<boolean>; busy: boolean;
  toast(text: string, bad?: boolean): void; ask(a: Ask): void;
  openExample(): void; closeExample(): void; pick(): void; upload(files: File[]): void; uploads: Upload[]; clearUploads(): void;
}
export interface Upload { name: string; text: string; bad?: boolean; busy?: boolean }
const Context = createContext<Ctx>(null as never);
export const useApp = () => useContext(Context);

const remember = { get: (k: string) => { try { return localStorage.getItem('tracker.' + k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem('tracker.' + k, v); } catch { /* storage is off */ } } };
const PAGES: Page[] = ['overview', 'units', 'missing', 'files', 'materials', 'schedule', 'work', 'performance', 'reports', 'team', 'guide'];
const readHash = (home: Page): { page: Page; params: Params } => { const [p, q] = location.hash.replace(/^#\/?/, '').split('?'); return { page: PAGES.includes(p as Page) ? (p as Page) : home, params: Object.fromEntries(new URLSearchParams(q || '')) }; };

export function useTracker(): { phase: Phase; ctx: Ctx | null; dialog: Ask | null; closeDialog(): void; note: { text: string; bad?: boolean; id: number } | null; api?: Backend['api'] } {
  const [phase, setPhase] = useState<Phase>({ at: 'loading' }), [state, setState] = useState<State>(emptyState), [demo, setDemo] = useState<State | null>(null), [day, setDay] = useState(today());
  const real = useRef<Backend | null>(null), demoBackend = useRef<Backend | null>(null), [role, setRoleState] = useState(() => { const r = Number(remember.get('role') ?? -1); return r >= -1 && r < 8 ? r : -1; });
  const [where, setWhere] = useState(() => readHash(role === -1 ? 'overview' : 'work')), [note, setNote] = useState<{ text: string; bad?: boolean; id: number } | null>(null), [dialog, setDialog] = useState<Ask | null>(null), [jobs, setJobs] = useState(0), [uploads, setUploads] = useState<Upload[]>([]);
  const name = useRef('Central planning'), account = phase.at === 'ready' ? phase.user : undefined;

  useEffect(() => { connect(setState, () => name.current).then((r) => { real.current = r.backend || null; setPhase(r.phase); if (r.phase.at === 'ready' && r.phase.user) { setRoleState(r.phase.user.role); if (r.phase.user.role !== -1 && !location.hash) setWhere({ page: 'work', params: {} }); } }); }, []);
  useEffect(() => { const h = () => setWhere(readHash('overview')); addEventListener('hashchange', h); const t = setInterval(() => setDay(today()), 60000); return () => { removeEventListener('hashchange', h); clearInterval(t); }; }, []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), note.bad ? 8000 : 4000); return () => clearTimeout(t); }, [note]);

  const shown = demo || state, m = useMemo(() => buildModel(shown, day), [shown, day]), planner = role === -1 || role >= m.users.length, who = planner ? 'Central planning' : m.users[role];
  name.current = account && !demo ? account.name : who;

  const toast = useCallback((text: string, bad?: boolean) => setNote({ text, bad, id: Date.now() }), []);
  const go = useCallback((page: Page, params: Params = {}) => { const q = new URLSearchParams(params).toString(), h = `#/${page}${q ? '?' + q : ''}`; setDialog(null); if (location.hash !== h) try { history.pushState(null, '', h); } catch { /* not allowed in this view */ } setWhere({ page, params }); scrollTo(0, 0); }, []);
  useEffect(() => { const h = () => setWhere(readHash('overview')); addEventListener('popstate', h); return () => removeEventListener('popstate', h); }, []);
  const set = useCallback((params: Params) => setWhere((w) => { const next = Object.fromEntries(Object.entries({ ...w.params, ...params }).filter(([, v]) => v !== '')), q = new URLSearchParams(next).toString(); try { history.replaceState(null, '', `#/${w.page}${q ? '?' + q : ''}`); } catch { /* not allowed in this view */ } return { page: w.page, params: next }; }), []);
  const inDialog = useRef(false); inDialog.current = !!dialog; // an open dialog shows the problem itself
  const run = useCallback(async (job: () => Promise<unknown>, done?: string) => { setJobs((n) => n + 1); try { await job(); if (done) toast(done); return true; } catch (e) { if (inDialog.current) throw e; toast((e as Error)?.message || 'It could not be saved. Try again.', true); return false; } finally { setJobs((n) => n - 1); } }, [toast]);
  const closeExample = useCallback(() => { setDemo(null); demoBackend.current = null; go('overview'); }, [go]);

  const pick = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.xlsx,.pdf,.png,.jpg,.jpeg'; i.id = 'file-input'; i.hidden = true; i.onchange = () => { upload([...(i.files || [])]); i.remove(); }; i.oncancel = () => i.remove(); document.getElementById('file-input')?.remove(); document.body.append(i); i.click(); };
  const upload = async (files: File[]) => {
    const b = real.current; if (!b || !files.length) return; if (demo) { setDemo(null); demoBackend.current = null; }
    const { importFile } = await import('../core/import.ts'), units = buildModel(state, day).units, list: Upload[] = files.map((f) => ({ name: f.name, text: 'Waiting', busy: true })), show = (i: number, u: Partial<Upload>) => { list[i] = { ...list[i], ...u }; setUploads([...list]); }; setUploads([...list]);
    const order = files.map((f, i) => ({ f, i })).sort((a, z) => +/\.xlsx$/i.test(z.f.name) - +/\.xlsx$/i.test(a.f.name)); let known = units.map((u) => ({ u: u.u, docs: u.docs }));
    for (const { f, i } of order) {
      show(i, { text: 'Reading' });
      try {
        const at = new Date().toISOString();
        if (/\.xlsx$/i.test(f.name)) {
          const r = importFile(new Uint8Array(await f.arrayBuffer()), f.name), data = { ...r.data, at }; if (JSON.stringify(data).length > 1500000 || (b.kind === 'artifact' && JSON.stringify(data).length > 250000)) throw new Error('The file is too large. Remove unused rows and try again.');
          if (r.kind === 'units') { await b.set('units', r.id, data, `Uploaded ${f.name}. ${r.text}`); if (!known.some((k) => k.u === r.id)) known.push({ u: r.id, docs: [] }); } else await b.set('main', r.kind, data, `Uploaded ${f.name}. ${r.text}`);
          if (r.kind === 'ifc') known = [...r.data.units.map((u) => ({ u: u.u, docs: u.docs })), ...known]; show(i, { text: r.text, busy: false });
        } else {
          if (/\.xls$/i.test(f.name)) throw new Error('This is an old Excel file. Save it as .xlsx and upload it again.'); if (!/\.(pdf|png|jpe?g)$/i.test(f.name)) throw new Error('Use .xlsx for lists, and PDF, PNG or JPG for drawings.'); if (!b.upload) throw new Error(b.kind === 'browser' ? 'Drawings cannot be kept in this view.' : 'Your access does not allow drawing uploads.');
          const up = f.name.toUpperCase(), hit = known.flatMap((k) => k.docs.map(([d]) => ({ u: k.u, d }))).find((x) => up.includes(x.d.toUpperCase())), no = up.match(/U(?:NIT)?[\s_-]*(\d{3,5}[A-Z]?)(?![A-Z0-9])/)?.[1], unit = hit?.u || (known.some((k) => k.u === no) ? no! : ''), id = crypto.randomUUID().slice(0, 13);
          await b.set('drawings', id, { id, name: f.name, aid: await b.upload(f), unit, doc: hit?.d || '', at }, `Uploaded drawing ${f.name}`); show(i, { text: unit ? `Linked to unit ${unit}${hit ? `, ${hit.d}` : ''}` : 'Saved. Choose its unit under Drawings', busy: false });
        }
      } catch (e) { show(i, { text: (e as Error).message, bad: true, busy: false }); }
    }
    const bad = list.filter((u) => u.bad).length; toast(bad ? `${bad} of ${list.length} files could not be used. See the list for the reason` : `${list.length} ${list.length === 1 ? 'file' : 'files'} read`, bad > 0);
  };
  const ctx: Ctx | null = phase.at !== 'ready' ? null : {
    state: shown, m, b: (demo ? demoBackend.current : real.current)!, account, example: !!demo, role: planner ? -1 : role, planner, who,
    setRole: (r) => { setRoleState(r); remember.set('role', String(r)); go(r === -1 ? 'overview' : 'work'); }, ...where, go, set, run, busy: jobs > 0, toast, ask: setDialog,
    openExample: () => { demoBackend.current = memoryBackend(exampleState(), setDemo, () => name.current); go('overview'); }, closeExample, pick, upload, uploads, clearUploads: () => setUploads([]),
  };
  return { phase, ctx, dialog, closeDialog: () => setDialog(null), note, api: real.current?.api };
}
export const Provider = Context.Provider;
