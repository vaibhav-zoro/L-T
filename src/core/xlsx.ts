// A small reader and writer for .xlsx files. An .xlsx file is a zip of XML sheets.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export type Cell = string | number | boolean | Date | null;
export interface Sheet { name: string; rows: Cell[][] } // rows[r][c], both counted from 1

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? all).replace(/_x([\dA-F]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const attrs = (s: string) => Object.fromEntries([...s.matchAll(/([\w:]+)="([^"]*)"/g)].map((m) => [m[1], text(m[2])]));
const runs = (xml: string) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => text(m[1])).join('');
const plain = (xml: string) => xml.replace(/<(\/?)\w+:(?=\w)/g, '<$1'); // drops prefixes such as <x:row>
const colNo = (ref: string) => { let n = 0; for (const c of ref) { const k = c.charCodeAt(0) - 64; if (k < 1 || k > 26) break; n = n * 26 + k; } return n; };

const LIMIT = 200 * 1024 * 1024;
export function readXlsx(data: Uint8Array): Sheet[] {
  let size = 0; const zip = unzipSync(data, { filter: (f) => { if (!/\.(xml|rels)$/.test(f.name) || /drawing|comment|theme/i.test(f.name)) return false; size += f.originalSize; if (size > LIMIT) throw new Error('The file is too large.'); return true; } });
  const get = (p: string) => zip[p] ? plain(strFromU8(zip[p])) : '';
  const book = get('xl/workbook.xml'); if (!book) throw new Error('Not an Excel workbook.');
  const strings = [...get('xl/sharedStrings.xml').matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => runs(m[1] || ''));
  const styles = get('xl/styles.xml'), custom = Object.fromEntries([...styles.matchAll(/<numFmt\s([^>]*)\/?>/g)].map((m) => attrs(m[1])).map((a) => [a.numFmtId, a.formatCode]));
  const isDate = [...(styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] || '').matchAll(/<xf\s([^>]*?)\/?>/g)].map((m) => { const id = +attrs(m[1]).numFmtId, f = custom[id]; return f ? /[ymdh]/i.test(f.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) : (id >= 14 && id <= 22) || (id >= 45 && id <= 47); });
  const rels = Object.fromEntries([...get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s([^>]*)\/?>/g)].map((m) => attrs(m[1])).map((a) => [a.Id, a.Target]));
  const epoch = /date1904="(1|true)"/.test(book) ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return [...book.matchAll(/<sheet\s([^>]*)\/?>/g)].map((m) => attrs(m[1])).map((s) => {
    const target = rels[s['r:id'] || Object.entries(s).find(([k]) => k.endsWith(':id'))?.[1] || ''] || '', xml = get(target.startsWith('/') ? target.slice(1) : 'xl/' + target), rows: Cell[][] = []; let r = 0;
    for (const row of xml.matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      r = +attrs(row[1] || '').r || r + 1; const out: Cell[] = []; let c = 0;
      for (const cell of (row[2] || '').matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const a = attrs(cell[1] || ''), body = cell[2] || '', v = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]; c = a.r ? colNo(a.r) : c + 1; let x: Cell = null;
        if (a.t === 'inlineStr') x = runs(body).trim(); else if (v == null || a.t === 'e') x = null; else if (a.t === 's') x = (strings[+v] ?? '').trim(); else if (a.t === 'str') x = text(v).trim(); else if (a.t === 'b') x = v === '1'; else if (a.t === 'd') x = new Date(v);
        else x = isDate[+a.s] ? new Date(Math.round((epoch + +v * 864e5) / 1000) * 1000) : +v;
        if (x !== null && x !== '') out[c] = x;
      }
      if (out.length) rows[r] = out;
    }
    return { name: s.name, rows };
  });
}

// ---------- writing
export type Look = 'cell' | 'bold' | 'title' | 'head' | 'band';
export interface OutCell { v: Cell | undefined; look?: Look; fmt?: 'date' | 'time' | 'percent' | 'number' }
export interface OutSheet { name: string; widths: number[]; rows: OutCell[][]; freeze?: number; filter?: boolean }

const LOOKS: Look[] = ['cell', 'bold', 'title', 'head', 'band'], FMTS = [undefined, 'date', 'time', 'percent', 'number'] as const, FMT_ID = [0, 164, 165, 9, 166];
const xesc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const letter = (n: number): string => n > 26 ? letter(Math.floor((n - 1) / 26)) + letter(((n - 1) % 26) + 1) : String.fromCharCode(64 + n);
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';

/** Writes sheets with a heading row, borders, date formats and filters. Text is always stored as text, never as a formula. */
export function writeXlsx(sheets: OutSheet[]): Uint8Array {
  const files: Record<string, Uint8Array> = {}, put = (p: string, s: string) => { files[p] = strToU8(HEAD + s); };
  const xfs = LOOKS.flatMap((l, i) => FMT_ID.map((f) => `<xf numFmtId="${f}" fontId="${[0, 1, 2, 3, 1][i]}" fillId="${[0, 0, 0, 2, 3][i]}" borderId="${l === 'title' ? 0 : 1}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"${l === 'title' ? '' : ' wrapText="1"'}/></xf>`)).join('');
  const side = (s: string) => `<${s} style="thin"><color rgb="FFBFC3C9"/></${s}>`, font = (x: string) => `<font>${x}<name val="Calibri"/></font>`;
  put('xl/styles.xml', `<styleSheet xmlns="${NS}"><numFmts count="3"><numFmt numFmtId="164" formatCode="dd mmm yyyy"/><numFmt numFmtId="165" formatCode="dd mmm yyyy hh:mm"/><numFmt numFmtId="166" formatCode="#,##0.###"/></numFmts><fonts count="4">${font('<sz val="11"/>')}${font('<b/><sz val="11"/>')}${font('<b/><sz val="14"/>')}${font('<b/><sz val="11"/><color rgb="FFFFFFFF"/>')}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17191C"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEEF0"/></patternFill></fill></fills><borders count="2"><border/><border>${['left', 'right', 'top', 'bottom'].map(side).join('')}</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${LOOKS.length * FMTS.length}">${xfs}</cellXfs></styleSheet>`);
  const used = new Set<string>(), names = sheets.map((s) => { const base = s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 28); let n = base, i = 2; while (used.has(n.toLowerCase())) n = `${base} ${i++}`; used.add(n.toLowerCase()); return n; });
  sheets.forEach((s, i) => {
    const rows = s.rows.map((row, r) => `<row r="${r + 1}">${row.map((c, k) => {
      const at = `r="${letter(k + 1)}${r + 1}" s="${LOOKS.indexOf(c.look || 'cell') * FMTS.length + FMTS.indexOf(c.fmt)}"`, v = c.v;
      if (v == null || v === '') return `<c ${at}/>`; if (v instanceof Date) return `<c ${at}><v>${(v.getTime() - Date.UTC(1899, 11, 30)) / 864e5}</v></c>`;
      return typeof v === 'number' ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${xesc(String(v).slice(0, 32000))}</t></is></c>`;
    }).join('')}</row>`).join('');
    const f = s.freeze || 0, wide = Math.max(1, ...s.rows.map((r) => r.length));
    put(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0" showGridLines="0">${f ? `<pane ySplit="${f}" topLeftCell="A${f + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews><cols>${s.widths.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>${s.filter && f && s.rows.length > f ? `<autoFilter ref="A${f}:${letter(wide)}${s.rows.length}"/>` : ''}<pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`);
  });
  put('xl/workbook.xml', `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${names.map((n, i) => `<sheet name="${xesc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  put('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${PKG}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`);
  put('_rels/.rels', `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  put('[Content_Types].xml', `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`);
  return zipSync(files);
}
