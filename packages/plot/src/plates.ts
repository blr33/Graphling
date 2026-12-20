// Finds microplate grids (96-, 384-well and others) in plate-reader exports:
// BioTek Gen5, SoftMax Pro, Tecan i-control/Magellan, BMG LABTECH and similar
// files that lay out one read as rows A, B, C… by columns 1, 2, 3….
//
// The list of instruments and their layouts follows SigCurve's parsers
// (github.com/jameshyojaelee/SigCurve, MIT licence, © James Lee); this is a single
// layout-based reader rather than one parser per instrument.

import { toNumber } from "./csvimport";
import type { Cell } from "./model";

export interface PlateRead {
  /** Heading found above the grid, such as "Read 1:450" or "Raw Data (450)". */
  name: string;
  /** Row letters (A, B, …), in order. */
  rows: string[];
  /** Column numbers (1, 2, …), in order. */
  columns: number[];
  /** values[row][column]. Overflow and blank wells are null. */
  values: Cell[][];
  /** Wells the instrument flagged as over range (OVRFLW and similar), such as "A6". */
  overflow: string[];
}

export interface PlateFile {
  instrument?: string;
  reads: PlateRead[];
}

const OVERFLOW = /^(ovrflw|overflow|over|\*{3,}|\?{3,}|sat(urated)?|masked|invalid)$/i;

export function detectInstrument(text: string): string | undefined {
  if (/^\s*##BLOCKS=/m.test(text) || (/^\s*Plate:/m.test(text) && /~End/.test(text)) || /SoftMax/i.test(text)) return "SoftMax Pro";
  if (/BioTek|\bGen5\b/i.test(text) || /^\s*Read\s+\d+\s*:/im.test(text)) return "BioTek Gen5";
  if (/Tecan|Magellan|i-control|Infinite\s*\d+/i.test(text) || /^\s*<>\s*[\t,;]\s*1\b/m.test(text)) return "Tecan";
  if (/BMG\s*LABTECH|CLARIOstar|PHERAstar|FLUOstar|POLARstar|SPECTROstar|VANTAstar/i.test(text)) return "BMG LABTECH";
  if (/Synergy|Cytation|Epoch/i.test(text)) return "BioTek Gen5";
  if (/EnVision|EnSpire|VICTOR/i.test(text)) return "PerkinElmer";
  return undefined;
}

const rowLetter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : "A" + String.fromCharCode(65 + i - 26));

/** Index of the first of at least three consecutive whole numbers 1, 2, 3… in a row, and how many there are. */
function numberRun(cells: string[]): { start: number; count: number } | null {
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].trim() !== "1") continue;
    let k = 0;
    while (i + k < cells.length && cells[i + k].trim() === String(k + 1)) k++;
    if (k >= 3) return { start: i, count: k };
  }
  return null;
}

/** Splits lines on the delimiter used most across the whole file (instrument files often start with lines that have none). */
function splitLines(text: string): string[][] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n|\r/);
  const count = (d: string) => lines.reduce((s, l) => s + l.split(d).length - 1, 0);
  const delim = ["\t", ",", ";"].map((d) => [d, count(d)] as const).sort((a, b) => b[1] - a[1])[0][0];
  return lines.map((l) => {
    const out: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (quoted) {
        if (ch === '"' && l[i + 1] === '"') (cell += '"'), i++;
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === "") quoted = true;
      else if (ch === delim) out.push(cell), (cell = "");
      else cell += ch;
    }
    out.push(cell);
    return out;
  });
}

/** Finds every plate grid in the text. Returns no reads for ordinary tables. */
export function findPlates(text: string): PlateFile {
  const instrument = detectInstrument(text);
  const lines = splitLines(text);
  const reads: PlateRead[] = [];
  for (let i = 0; i < lines.length; i++) {
    const run = numberRun(lines[i]);
    if (!run) continue;
    const before = (lines[i][run.start - 1] ?? "").trim();
    // The cell left of "1" is empty, a corner mark ("<>"), or a label such as "Temperature(°C)".
    const cornerOk = run.start === 0 || before === "" || before === "<>" || /temp|well|row/i.test(before);
    if (!cornerOk) continue;
    const values: Cell[][] = [];
    const letters: string[] = [];
    const overflow: string[] = [];
    let lettered = 0;
    let j = i + 1;
    for (; j < lines.length && values.length < 32; j++) {
      const row = lines[j];
      const cells = Array.from({ length: run.count }, (_, k) => (row[run.start + k] ?? "").trim());
      const label = (row[run.start - 1] ?? "").trim();
      const expected = rowLetter(values.length);
      const isLetter = label.toUpperCase() === expected;
      const nums = cells.map((c) => toNumber(c));
      const flagged = cells.map((c) => OVERFLOW.test(c));
      if (!nums.some((v) => v !== null) && !flagged.some(Boolean)) break;
      // A row whose label is a different word (not the next letter or blank/number) ends the grid.
      if (label && !isLetter && toNumber(label) === null && !/^[A-Z]{1,2}$/i.test(label)) break;
      if (isLetter) lettered++;
      flagged.forEach((f, k) => f && overflow.push(`${expected}${k + 1}`));
      values.push(nums);
      letters.push(expected);
    }
    if (values.length < 2) continue;
    // Without row letters, accept only when the file is a known instrument export (SoftMax Pro writes none).
    if (lettered < values.length && !(instrument && lettered === 0)) continue;
    reads.push({ name: readName(lines, i, instrument, reads.length), rows: letters, columns: Array.from({ length: run.count }, (_, k) => k + 1), values, overflow });
    i = j - 1;
  }
  return { instrument, reads };
}

/** The nearest heading above a grid: "Read 1:450", "Raw Data (450)", a SoftMax "Plate:" line, or "Wavelength: 450 nm". */
function readName(lines: string[][], header: number, instrument: string | undefined, index: number): string {
  for (let k = header - 1; k >= Math.max(0, header - 12); k--) {
    const cells = lines[k].map((c) => c.trim()).filter(Boolean);
    if (!cells.length) continue;
    if (numberRun(lines[k])) break; // the previous grid
    if (/^Plate:$/i.test(cells[0])) {
      // SoftMax Pro: "Plate:  Plate1  1.3  PlateFormat  Endpoint  Absorbance  Raw … 450 …"
      const wl = cells.find((c, n) => n > 5 && /^\d{3}$/.test(c));
      return [cells[1], cells[5], wl && `${wl} nm`].filter(Boolean).join(", ");
    }
    const joined = cells.join(" ");
    if (/read|data|wavelength|label|plate|measurement|absorbance|fluorescence|luminescence|od\b|\(\d{3}\)/i.test(joined) && joined.length <= 80) return joined.replace(/\s+/g, " ");
  }
  return `${instrument ? `${instrument} read` : "Plate"} ${index + 1}`;
}

/** The read as a small CSV table ("Row, Col 1, Col 2…"), so the normal import steps can read it. */
export function plateCsv(read: PlateRead): string {
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = ["Row", ...read.columns.map((c) => `Col ${c}`)].map(q).join(",");
  const body = read.values.map((r, i) => [read.rows[i], ...r.map((v) => (v === null ? "" : String(v)))].join(","));
  return [head, ...body].join("\n") + "\n";
}
