// The records the app stores, and the shapes it works out from them.
// Stored names are short because every record is saved and sent as JSON.

export type StageId = 'stores' | 'blast' | 'cut' | 'pcut' | 'sub' | 'pproc' | 'sup' | 'pad' | 'panel' | 'esup' | 'epad' | 'unit' | 'paint' | 'erect';

// ---------- stored records

export interface Issue { t: string; d: string }

/** One cutting nest: the parts cut from one plate or one bar. */
export interface StoredNest {
  id: string; plate: boolean;
  th: number;      // thickness in mm, plates only
  sec: string;     // section such as HP160X8, profiles only
  gr: string;      // steel grade
  L: number; W: number; // largest part on the nest, mm
  n: number;       // number of parts
  m: number;       // total length of parts, metres
  kg: number;
  parts: string[];
  scrap: boolean;  // the part list says every part is cut from scrap
  mixed?: string;  // its rows do not agree on the material
}
export interface Panel { id: string; kg: number; n: number; nests: string[]; subs: string[] }
export interface Subassembly { id: string; kg: number; n: number; nests: string[] }
export interface PartList { unit: string; name: string; rows: number; kg: number; nests: StoredNest[]; panels: Panel[]; subs: Subassembly[]; issues?: Issue[]; at?: string }

/** One line of the stock list. A line can hold many plates with codes from..from+q-1. */
export interface StockRow {
  id: string; line: string; plate: boolean; gr: string; th: number; W: number; L: number; sec: string;
  q: number;       // delivered
  hold: number;    // delivered but not accepted
  iss: number;     // already issued
  grin: string; loc: string; uom: string;
  pre: string; from: number; w: number; to?: number; desc: string;
}
export interface StockList { name: string; date: string; rows: StockRow[]; issues?: Issue[]; at?: string }
export interface UnitRow { u: string; date: string; wt: number; docs: [string, string][] }
export interface UnitList { name: string; units: UnitRow[]; issues?: Issue[]; at?: string }
export interface NormList { name: string; norms: Partial<Record<StageId, number>>; issues?: Issue[]; at?: string }
export interface PriorityList { name: string; rows: [number, string, string, string][]; issues?: Issue[]; at?: string }

export interface Setup {
  users?: string[]; assign?: Partial<Record<StageId, number>>;
  start?: string; off?: number;                      // first working day, weekly day off (-1 = none)
  norms?: Partial<Record<StageId, number>>; bays?: Partial<Record<StageId, number>>;
  extra?: Record<string, { sup?: number; pad?: boolean }>;
  dates?: Record<string, string>;                    // planned dates changed by the planner
  grades?: Record<string, string>;                   // approved stock grades for a nest grade, separated by commas
  ack?: Record<string, string>;                      // file notes marked as checked
}
export type PlanDates = Partial<Record<StageId, [string, string]>>;
export interface SavedPlan { at: string; u: Record<string, PlanDates> }

export interface Progress { s?: string | null; f?: string | null; h?: string | null; r?: string | null; by?: string | null }
export interface AddedStock { id: string; plate: boolean; th: number; sec: string; gr: string; L: number; W: number; q: number; code: string; loc?: string; at: string }
export interface Offcut { id: string; code: string; from: string; th: number; gr: string; L: number; W: number; unit: string; nest: string; at: string; grin?: string }
export interface Drawing { id: string; name: string; aid: string; unit: string; doc: string; at: string }
export interface LogEntry { t: string; w: string; x: string; u?: string }

/** Size and material of a plate at the moment it was confirmed. */
export interface Snapshot { th: number; sec: string; gr: string; L: number; W: number; grin: string }

export interface State {
  setup: Setup | null; norms: NormList | null; ifc: UnitList | null; stock: StockList | null; prio: PriorityList | null; plan: SavedPlan | null;
  units: Record<string, PartList>;
  match: Record<string, { m: Record<string, { k: string; code: string; p?: Snapshot | null } | null> }>;
  progress: Record<string, { items: Record<string, Progress> }>;   // key: unit_stage
  added: Record<string, AddedStock>;
  offcuts: Record<string, Offcut>;
  drawings: Record<string, Drawing>;
  recv: Record<string, { d: Record<string, string | null> }>;       // documents marked received
  log: Record<string, { e: Record<string, LogEntry | null> }>;
}
export type MainId = 'setup' | 'norms' | 'ifc' | 'stock' | 'prio' | 'plan';
export type Collection = 'main' | 'units' | 'match' | 'progress' | 'added' | 'offcuts' | 'drawings' | 'recv' | 'log';
export const MAIN: MainId[] = ['setup', 'norms', 'ifc', 'stock', 'prio', 'plan'];
export const COLLECTIONS: Exclude<Collection, 'main'>[] = ['units', 'match', 'progress', 'added', 'offcuts', 'drawings', 'recv', 'log'];
export const emptyState = (): State => ({ setup: null, norms: null, ifc: null, stock: null, prio: null, plan: null, units: {}, match: {}, progress: {}, added: {}, offcuts: {}, drawings: {}, recv: {}, log: {} });

// ---------- worked out

/** One plate, one offcut, or one line of bars that a nest can be cut from. */
export interface Piece { k: string; code: string; grin: string; plate: boolean; th: number; sec: string; gr: string; L: number; W: number; q: number; loc: string; from: 'list' | 'added' | 'offcut' | 'scrap' | 'gone'; row?: string }

export type MatchState = 'confirmed' | 'suggested' | 'choose' | 'short';
export interface Nest extends StoredNest {
  rank: number; match: MatchState; piece?: Piece;
  exact?: boolean;     // the nest is named after this stock code
  options?: Piece[];   // the same code in more than one delivery
  grades?: string[];   // other grades approved for this nest
  note?: string;       // why a person must decide
  warn?: string;       // the match works, but look at it
  problem?: string;    // already issued, but wrong
}

export type ItemState = 'done' | 'hold' | 'run' | 'ready' | 'wait';
export interface Item {
  id: string; label: string; sub: string; unit: string; stage: StageId; state: ItemState;
  s?: string | null; f?: string | null; h?: string | null; r?: string | null; by?: string | null;
  why: string; on?: StageId;   // what a waiting item waits for
  q: number; nest?: Nest;
}

export type Status = 'done' | 'hold' | 'late' | 'run' | 'ready' | 'wait';
export interface StageInfo {
  items: Item[]; n: number; count: Record<ItemState, number>;
  qty: number; share: number;      // share finished, 0 to 1
  days: number;                    // planned working days
  draft: [string, string]; planned: [string, string]; saved: boolean;
  started: string; finished: string; expected: string;
  late: number; status: Status; why: string;
}
export interface Check { id: 'part' | 'stock' | 'match' | 'docs' | 'qty' | 'plan'; name: string; state: 'ok' | 'part' | 'no' | 'na'; text: string; brief: string }
export interface Shortage { key: string; nest: Nest; plate: boolean; q: number; need: string; min: string }
export interface Unit {
  u: string; date: string; docs: [string, string][]; wt: number; priority: number;
  part?: PartList; nests: Nest[]; mt: number; matchCount: Record<MatchState, number>;
  stages: Partial<Record<StageId, StageInfo>>;
  progress: number; planned: number; status: Status | 'none'; plannedFinish: string; expected: string; started: string; finished: string; slip: number; lateStages: number;
  files: Drawing[]; gotDoc: Record<string, boolean>; docsIn: number; drawingsOk: boolean; materialOk: boolean; workfront: boolean;
  shortages: Shortage[]; checks: Check[];
}
export interface Missing { group: string; level: 'stop' | 'soon' | 'optional'; unit: string; title: string; detail: string; to: Page; act: string; shortage?: Shortage; docs?: [string, string][] }
export type Page = 'overview' | 'units' | 'missing' | 'files' | 'materials' | 'schedule' | 'work' | 'performance' | 'reports' | 'team' | 'guide';
export interface Model {
  today: string; units: Unit[]; byId: Record<string, Unit>; loaded: Unit[];
  users: string[]; assign: Record<StageId, number>; norms: Record<StageId, number>; bays: Partial<Record<StageId, number>>;
  start: string; off: number; pieces: Piece[]; bars: Piece[]; usedBy: Record<string, string>; barUse: Record<string, number>;
  missing: Missing[]; planSaved: string;
}
