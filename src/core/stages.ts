import type { StageId, Status } from './types.ts';

export interface Stage { id: StageId; no: string; name: string; short: string; verb: string; done: string; norm: number; unit: string; after: StageId[] }

/** The stages of the report format. "after" lists what must finish first inside the same unit. */
export const STAGES: Stage[] = [
  { id: 'stores', no: '2a', name: 'Stores', short: 'Stores', verb: 'Issue', done: 'issued', norm: 0, unit: 'nests', after: [] },
  { id: 'blast', no: '2b', name: 'Blasting and priming', short: 'Blasting', verb: 'Blast and prime', done: 'primed', norm: 2000, unit: 'sqm', after: ['stores'] },
  { id: 'cut', no: '2c', name: 'Plate cutting', short: 'Plate cutting', verb: 'Cut', done: 'cut', norm: 2000, unit: 'sqm', after: ['blast'] },
  { id: 'pcut', no: '2c', name: 'Profile cutting', short: 'Profile cutting', verb: 'Cut', done: 'cut', norm: 5, unit: 'km', after: ['blast'] },
  { id: 'sub', no: '2d', name: 'Subassembly shop', short: 'Subassembly', verb: 'Assemble', done: 'assembled', norm: 50, unit: 'MT', after: ['cut'] },
  { id: 'pproc', no: '2e', name: 'Profile processing', short: 'Processing', verb: 'Process', done: 'processed', norm: 5, unit: 'km', after: ['pcut'] },
  { id: 'sup', no: '2f', name: 'Supports fabrication', short: 'Supports', verb: 'Fabricate', done: 'fabricated', norm: 10, unit: 'MT', after: [] },
  { id: 'pad', no: '2g', name: 'Padeyes and strengthening', short: 'Padeyes', verb: 'Fabricate', done: 'fabricated', norm: 0, unit: 'lots', after: [] },
  { id: 'panel', no: '3a', name: 'Panel fabrication', short: 'Panels', verb: 'Fabricate', done: 'fabricated', norm: 0.1, unit: 'units', after: ['sub', 'pproc', 'cut'] },
  { id: 'esup', no: '3b', name: 'Erection of supports', short: 'Fit supports', verb: 'Erect', done: 'erected', norm: 10, unit: 'MT', after: ['panel', 'sup'] },
  { id: 'epad', no: '3c', name: 'Erection of padeyes', short: 'Fit padeyes', verb: 'Erect', done: 'erected', norm: 0, unit: 'lots', after: ['panel', 'pad'] },
  { id: 'unit', no: '4', name: 'Unit assembly', short: 'Unit assembly', verb: 'Assemble', done: 'assembled', norm: 0.06, unit: 'units', after: ['panel', 'esup', 'epad'] },
  { id: 'paint', no: '5', name: 'Final painting', short: 'Painting', verb: 'Paint', done: 'painted', norm: 0.3, unit: 'units', after: ['unit'] },
  { id: 'erect', no: '6', name: 'Erection of unit', short: 'Erection', verb: 'Erect', done: 'erected', norm: 0.1, unit: 'units', after: ['paint'] },
];
export const STAGE = Object.fromEntries(STAGES.map((s) => [s.id, s])) as Record<StageId, Stage>;

export const STATUS: Record<Status, string> = { done: 'Finished', hold: 'On hold', late: 'Late', run: 'In progress', ready: 'Ready to start', wait: 'Waiting' };

/** How the stages are shared out for 6, 7 or 8 users. */
const TEAMS: Record<number, [string, string][]> = {
  8: [['Stores', 'stores'], ['Blasting and priming', 'blast'], ['Cutting shop', 'cut pcut'], ['Subassembly shop', 'sub'], ['Profile processing', 'pproc'], ['Supports and padeyes', 'sup pad esup epad'], ['Panel fabrication', 'panel'], ['Unit assembly', 'unit paint erect']],
  7: [['Stores', 'stores'], ['Blasting and priming', 'blast'], ['Cutting shop', 'cut pcut'], ['Subassembly and supports', 'sub sup pad'], ['Profile processing', 'pproc'], ['Panel fabrication', 'panel esup epad'], ['Unit assembly', 'unit paint erect']],
  6: [['Stores', 'stores'], ['Blasting and priming', 'blast'], ['Cutting and profiles', 'cut pcut pproc'], ['Subassembly and supports', 'sub sup pad'], ['Panel fabrication', 'panel esup epad'], ['Unit assembly', 'unit paint erect']],
};
export function team(size: number): { users: string[]; assign: Record<StageId, number> } {
  const rows = TEAMS[size] || TEAMS[8], assign = {} as Record<StageId, number>;
  rows.forEach(([, ids], i) => ids.split(' ').forEach((s) => { assign[s as StageId] = i; }));
  return { users: rows.map((r) => r[0]), assign };
}
