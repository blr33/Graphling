// Grouped tables: two grouping variables, one along the X axis (rows) and one shown by
// colour and named in the legend (data sets), with replicate values in each cell.

import type { Cell, ColumnTable, DataTable, GraphKind, GraphSpec, GroupedTable } from "./model";
import { presetName, STYLES } from "./style";
import { mmToPt } from "./units";

/** The graph type whose drawing rules a grouped graph shares, group by group. */
export const baseKind = (k: GraphKind): GraphKind => (k === "groupedDot" ? "scatter" : k === "groupedBar" ? "bar" : k);

/** Rows in use: everything up to the last row with a title or a value. */
export function groupedRows(t: GroupedTable): number {
  let n = Math.max(t.rowNames.length, ...t.datasets.flatMap((d) => d.values.map((v) => v.length)), 0);
  while (n > 0 && !t.rowNames[n - 1]?.trim() && t.datasets.every((d) => d.values.every((v) => (v[n - 1] ?? null) === null))) n--;
  return n;
}

export const groupedRowName = (t: GroupedTable, r: number) => t.rowNames[r]?.trim() || `Row ${r + 1}`;

/** Names one cell of a grouped table, so a two-group test can point at it. */
export const cellId = (datasetId: string, row: number) => `${datasetId}|${row}`;

/**
 * Every cell as its own column, in drawing order (row by row, then data set by data set).
 * Two-group tests and their brackets use this order.
 */
export function groupedCells(t: GroupedTable): ColumnTable {
  const rows = groupedRows(t);
  return {
    id: t.id,
    kind: "column",
    name: t.name,
    columns: Array.from({ length: rows }, (_, r) => t.datasets.map((d) => ({ id: cellId(d.id, r), name: `${groupedRowName(t, r)}: ${d.name}`, values: d.values.map((v) => v[r] ?? null) }))).flat(),
  };
}

/** Plot width that gives neighbouring groups of points room: the style's usual width or more, up to a double-column figure. */
function fittedWidth(g: GraphSpec, t: GroupedTable): number {
  const cells = Math.max(1, groupedRows(t)) * Math.max(1, t.datasets.length);
  return Math.round(Math.max(STYLES[presetName(g.styleName)].xy[0], Math.min(mmToPt(130), (cells * g.symbolSize * 3.6) / CLUSTER)));
}

export const fitGroupedWidth = (g: GraphSpec, t: GroupedTable): GraphSpec => ({ ...g, plotWidth: fittedWidth(g, t) });

/** After rows or groups are added or removed, refits a graph's width, unless the user has set a width of their own. */
export function refitGroupedWidth(g: GraphSpec, before: DataTable, after: DataTable): GraphSpec {
  if (before.kind !== "grouped" || after.kind !== "grouped" || g.tableId !== after.id) return g;
  const width = fittedWidth(g, after);
  return g.plotWidth === fittedWidth(g, before) && g.plotWidth !== width ? { ...g, plotWidth: width } : g;
}

/** Share of each X category's slot that its groups fill; the rest separates neighbouring categories. */
export const CLUSTER = 0.8;

export interface NameSplit {
  /** Distinct first and last parts, in the order they appear. */
  first: string[];
  last: string[];
  /** The two parts of each name, in table order. */
  parts: [string, string][];
}

const SEPARATORS = [/\s*[:;|/]\s*/g, /\s*,\s*/g, /\s+[-–—+]\s+/g, /_+/g, /\s+/g, /-/g];

/**
 * Splits names such as "WT vehicle", "WT drug", "KO vehicle", "KO drug" into two variables.
 * Returns null unless the parts repeat: at least two of each, and most combinations present.
 */
export function splitNames(names: string[]): NameSplit | null {
  if (names.length < 3) return null;
  let best: { split: NameSplit; score: number } | null = null;
  const consider = (parts: ([string, string] | null)[]) => {
    if (!parts.every((p): p is [string, string] => !!p && !!p[0] && !!p[1])) return;
    if (new Set(parts.map((p) => p.join("\u0000"))).size < parts.length) return;
    const first = [...new Set(parts.map((p) => p[0]))];
    const last = [...new Set(parts.map((p) => p[1]))];
    if (first.length < 2 || last.length < 2) return;
    const score = parts.length / (first.length * last.length);
    if (score >= 0.6 && (!best || score > best.score + 1e-9)) best = { split: { first, last, parts }, score };
  };
  const clean = names.map((n) => n.trim());
  consider(clean.map((n) => /^(.+?)\s*\((.+)\)$/.exec(n)).map((m) => (m ? [m[1], m[2]] : null)));
  for (const sep of SEPARATORS) {
    const cuts = clean.map((n) => [...n.matchAll(sep)].filter((m) => m.index > 0 && m.index + m[0].length < n.length));
    const at = (pick: (c: RegExpExecArray[]) => RegExpExecArray | undefined) =>
      consider(cuts.map((c, i) => {
        const m = pick(c);
        return m ? [clean[i].slice(0, m.index).trim(), clean[i].slice(m.index + m[0].length).trim()] : null;
      }));
    at((c) => c[0]);
    at((c) => c[c.length - 1]);
  }
  return (best as { split: NameSplit } | null)?.split ?? null;
}

export interface GroupedBlock {
  rowNames: string[];
  replicates: number;
  datasets: { name: string; values: Cell[][] }[];
}

/** Collects values by category and group, keeping the order in which each first appears. */
export function collectGrouped(items: { category: string; group: string; value: number }[]): GroupedBlock {
  const rowNames = [...new Set(items.map((i) => i.category))];
  const groups = [...new Set(items.map((i) => i.group))];
  const cells = new Map<string, number[]>();
  const key = (c: string, g: string) => `${c}\u0000${g}`;
  for (const i of items) cells.set(key(i.category, i.group), [...(cells.get(key(i.category, i.group)) ?? []), i.value]);
  const replicates = Math.max(1, ...[...cells.values()].map((v) => v.length));
  return {
    rowNames,
    replicates,
    datasets: groups.map((g) => ({ name: g, values: Array.from({ length: replicates }, (_, k) => rowNames.map((c) => cells.get(key(c, g))?.[k] ?? null)) })),
  };
}

const num = (s: string | undefined): Cell => {
  const t = (s ?? "").trim().replace(/,/g, "");
  return t !== "" && Number.isFinite(Number(t)) ? Number(t) : null;
};

/**
 * Reads a whole table pasted from a spreadsheet, in either common arrangement:
 * - a list: category, group, value on each row (with or without a title row);
 * - a grid: categories down the side and groups across the top. A group title that is repeated,
 *   or followed by blank cells, covers several replicate columns; a repeated category covers several rows.
 * Returns null when the block is neither, such as a plain block of numbers.
 */
export function parseGroupedBlock(block: string[][]): GroupedBlock | null {
  const rows = block.map((r) => r.map((s) => s.trim())).filter((r) => r.some(Boolean));
  const width = Math.max(0, ...rows.map((r) => r.length));
  const isText = (s: string | undefined) => !!s && num(s) === null;
  if (!rows.length || width < 2) return null;

  // A list has two columns of names, so only its title row may have words in the value column.
  if (width === 3) {
    const body = num(rows[0][2]) === null ? rows.slice(1) : rows;
    const complete = body.every((r) => !!r[0] && !!r[1] && !isText(r[2]));
    if (body.length >= 2 && complete && body.every((r) => isText(r[1])) && body.some((r) => num(r[2]) !== null))
      return collectGrouped(body.flatMap((r) => (num(r[2]) === null ? [] : [{ category: r[0], group: r[1], value: num(r[2])! }])));
  }

  const head = rows[0];
  const body = rows.slice(1);
  if (!body.length || !head.slice(1).some(isText) || head.slice(1).some((s) => num(s) !== null)) return null;
  if (body.some((r) => r.slice(1).some(isText))) return null;
  // Titles carry over blank cells to their right (merged cells in a spreadsheet).
  const titles: string[] = [];
  for (let c = 1; c < width; c++) titles.push(head[c] || titles[titles.length - 1] || `Data set ${c}`);
  let category = "";
  const items: { category: string; group: string; value: number }[] = [];
  const names: string[] = [];
  body.forEach((r, i) => {
    category = r[0] || category || `Row ${i + 1}`;
    if (!names.includes(category)) names.push(category);
    titles.forEach((group, c) => {
      const v = num(r[c + 1]);
      if (v !== null) items.push({ category, group, value: v });
    });
  });
  const out = collectGrouped(items);
  // Keep the order down the side and across the top, including rows and groups with no values yet.
  const groups = [...new Set(titles)];
  return {
    rowNames: names,
    replicates: out.replicates,
    datasets: groups.map((g) => {
      const d = out.datasets.find((x) => x.name === g);
      return { name: g, values: Array.from({ length: out.replicates }, (_, k) => names.map((n) => d?.values[k][out.rowNames.indexOf(n)] ?? null)) };
    }),
  };
}
