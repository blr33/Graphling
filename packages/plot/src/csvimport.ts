// Reading dropped CSV files: find the numeric columns, tidy sample names, spot the
// control, and propose a few ways to graph the data. The file itself is never
// changed; every choice is stored in an ImportRecipe that rebuilds the table.
import type { Cell, ColumnTable, DataTable, ImportRecipe, SourceFile, XYTable } from "./model";

/** Splits CSV, TSV or semicolon-separated text into rows of cells. Handles quoted cells. */
export function parseDelimited(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, "");
  const firstLine = body.slice(0, body.search(/\r?\n|$/));
  const counts = [",", "\t", ";"].map((d) => [d, firstLine.split(d).length] as const);
  const delim = counts.sort((a, b) => b[1] - a[1])[0][1] > 1 ? counts[0][0] : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** A number from a cell, allowing "12.5%", "1,234" and spaces; null when it is not a number. */
export function toNumber(s: string | undefined): Cell {
  if (s === undefined) return null;
  let t = s.trim().replace(/%$/, "").trim();
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  if (t === "" || /^(n\/?a|nan|-|—)$/i.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

export interface ColumnInfo {
  index: number;
  /** Header as written in the file. */
  header: string;
  /** Header tidied for display, for example "Live | Freq. of Parent" becomes "Live (% of parent)". */
  label: string;
  numeric: boolean;
  /** Share of non-empty cells that are numbers. */
  numericShare: number;
  distinct: number;
}

export interface CsvSummary {
  hasHeader: boolean;
  columns: ColumnInfo[];
  /** Data rows (header removed). */
  rows: string[][];
  /** Best guess at the column holding sample names. */
  labelColumn?: number;
  numericColumns: number[];
}

/** Rows that summarise others (FlowJo adds Mean and SD rows) and are not samples. */
const SUMMARY_ROW = /^(mean|average|sd|s\.d\.|std\.? ?dev|sem|median|cv|min|max|count|total)$/i;

export function summarize(text: string): CsvSummary {
  const all = parseDelimited(text);
  const width = Math.max(0, ...all.map((r) => r.length));
  const first = all[0] ?? [];
  const rest = all.slice(1);
  // A header row has text where the rows below have numbers.
  const hasHeader =
    all.length > 1 &&
    first.some((c, i) => toNumber(c) === null && c.trim() !== "" && rest.some((r) => toNumber(r[i]) !== null)) &&
    first.filter((c) => toNumber(c) !== null).length < first.filter((c) => c.trim() !== "").length;
  let rows = hasHeader ? rest : all;
  const headers = Array.from({ length: width }, (_, i) => (hasHeader ? first[i]?.trim() ?? "" : "") || `Column ${i + 1}`);
  const columns: ColumnInfo[] = headers.map((header, index) => {
    const cells = rows.map((r) => r[index] ?? "").filter((c) => c.trim() !== "");
    const nums = cells.filter((c) => toNumber(c) !== null).length;
    const share = cells.length ? nums / cells.length : 0;
    return { index, header, label: cleanHeader(header), numeric: cells.length > 0 && share >= 0.8, numericShare: share, distinct: new Set(cells).size };
  });
  const textCols = columns.filter((c) => !c.numeric && c.distinct > 1);
  const labelColumn = textCols.length ? textCols[0].index : undefined;
  if (labelColumn !== undefined) rows = rows.filter((r) => !SUMMARY_ROW.test((r[labelColumn] ?? "").trim()));
  return { hasHeader, columns, rows, labelColumn, numericColumns: columns.filter((c) => c.numeric).map((c) => c.index) };
}

/** Tidies a column header, including FlowJo statistic headers such as "Lymphocytes/Live | Freq. of Parent (%)". */
export function cleanHeader(h: string): string {
  let s = h.trim();
  const bar = s.split("|").map((x) => x.trim());
  if (bar.length > 1) {
    const gate = bar[0].split("/").pop()!.trim();
    const stat = bar.slice(1).join(" ").replace(/\s*\(%\)\s*/, "").trim();
    const nice = /freq\.? of parent/i.test(stat) ? "% of parent" : /freq\.? of grandparent/i.test(stat) ? "% of grandparent" : /freq\.? of total/i.test(stat) ? "% of total" : stat.replace(/\bFreq\.?/i, "Frequency");
    s = `${gate} (${nice})`;
  }
  return s.replace(/_/g, " ").replace(/\s+/g, " ").trim() || h;
}

/** Tidies one sample name: file extensions, FlowJo specimen prefixes, underscores. */
export function cleanLabel(s: string): string {
  return s
    .trim()
    .replace(/\.(fcs|csv|tsv|txt|xlsx?|lmd)$/i, "")
    .replace(/^(sample:\s*)/i, "")
    .replace(/^(specimen|sample|tube|well)[_ -]?\d+[_ -]+/i, "")
    .replace(/^[A-H]\d{1,2}[_ -]+(?=\S)/, "") // plate well prefixes such as B03_
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Removes words every label shares at the start or end (for example a date or experiment name). */
export function stripShared(labels: string[]): string[] {
  const uniq = [...new Set(labels)];
  if (uniq.length < 2) return labels;
  const words = uniq.map((l) => l.split(" "));
  let pre = 0;
  while (words.every((w) => w.length > pre + 1 && w[pre] === words[0][pre])) pre++;
  let suf = 0;
  while (words.every((w) => w.length > pre + suf + 1 && w[w.length - 1 - suf] === words[0][words[0].length - 1 - suf])) suf++;
  if (!pre && !suf) return labels;
  const map = new Map(uniq.map((l, i) => [l, words[i].slice(pre, words[i].length - suf).join(" ")]));
  return labels.map((l) => map.get(l) || l);
}

/** The group a sample belongs to when names differ only by a replicate number: "WT 1", "WT-2", "WT (3)", "WT rep2". */
export function replicateGroup(label: string): string {
  const g = label.replace(/[\s_-]*(\(\d{1,2}\)|(rep|replicate|r|#)\s*\d{1,2}|\d{1,2})$/i, "").trim();
  return g || label;
}

const CONTROL = /\b(control|ctrl|ctl|vehicle|veh|dmso|untreated|mock|no treatment|wild[\s-]?type|wt|beads?|unstained|isotype|pbs|blank|scram(bled)?|nt|non[\s-]?targeting|sham|naive|baseline)\b/i;

/** Picks the most likely control group from names, or undefined. */
export function guessControl(groups: string[]): string | undefined {
  const hits = groups.filter((g) => CONTROL.test(g));
  if (!hits.length) return undefined;
  // Prefer the most specific words.
  const rank = (g: string) => (/\b(vehicle|dmso|untreated|mock|control|ctrl)\b/i.test(g) ? 0 : /\b(wt|wild[\s-]?type)\b/i.test(g) ? 1 : 2);
  return hits.sort((a, b) => rank(a) - rank(b))[0];
}

/** Applies the recipe's renames, in order. A find text wrapped in slashes (/x_\d+/) is a pattern. */
function applyRenames(name: string, renames: ImportRecipe["renames"]): string {
  let out = name;
  for (const r of renames) {
    if (!r.find) continue;
    const m = /^\/(.+)\/([gimsu]*)$/.exec(r.find);
    try {
      out = m ? out.replace(new RegExp(m[1], m[2].includes("g") ? m[2] : m[2] + "g"), r.replace) : out.split(r.find).join(r.replace);
    } catch {
      // An invalid pattern is skipped rather than stopping the import.
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Group names for a set of raw labels, after cleaning, replicate merging and renames. */
function groupNames(raw: string[], recipe: ImportRecipe, merge: boolean): string[] {
  let names = recipe.cleanLabels ? stripShared(raw.map(cleanLabel)) : raw.map((s) => s.trim());
  if (merge) {
    const grouped = names.map(replicateGroup);
    // Merge only if it actually joins samples together.
    if (new Set(grouped).size < new Set(names).size) names = grouped;
  }
  return names.map((n) => applyRenames(n, recipe.renames) || n);
}

export interface BuiltImport {
  table: DataTable;
  /** Group names in drawing order, for the preview and the assistant. */
  groups: string[];
  control?: string;
}

const tid = (seed: string, i: number) => `${seed}-${i}`;

/** Rebuilds the table from the original file and the recipe. Deterministic: same file and recipe, same table. */
export function applyRecipe(source: SourceFile, recipe: ImportRecipe, tableId: string, name: string): BuiltImport {
  const sum = summarize(source.text);
  const col = (i: number) => sum.columns[i];
  if (recipe.shape === "xy") {
    const xi = recipe.xColumn ?? sum.numericColumns[0];
    const ys = recipe.valueColumns.filter((i) => i !== xi && col(i));
    const t: XYTable = {
      id: tableId,
      kind: "xy",
      name,
      xTitle: recipe.xTitle ?? col(xi)?.label ?? "X",
      x: sum.rows.map((r) => toNumber(r[xi])),
      replicates: 1,
      datasets: ys.map((i) => ({ id: tid(tableId, i), name: applyRenames(recipe.cleanLabels ? col(i).label : col(i).header, recipe.renames), values: [sum.rows.map((r) => toNumber(r[i]))] })),
      import: { sourceId: source.id, recipe },
    };
    t.datasets = t.datasets.filter((d) => !recipe.exclude.includes(d.name));
    return { table: t, groups: t.datasets.map((d) => d.name) };
  }
  let groups: { name: string; values: Cell[] }[];
  if (recipe.shape === "columns") {
    const names = groupNames(recipe.valueColumns.map((i) => (recipe.cleanLabels ? col(i)?.label : col(i)?.header) ?? ""), recipe, false);
    groups = recipe.valueColumns.map((i, k) => ({ name: names[k], values: sum.rows.map((r) => toNumber(r[i])) }));
  } else {
    const li = recipe.labelColumn ?? sum.labelColumn ?? 0;
    const vi = recipe.valueColumns[0] ?? sum.numericColumns[0];
    const names = groupNames(sum.rows.map((r) => r[li] ?? ""), recipe, recipe.mergeReplicates);
    const byName = new Map<string, Cell[]>();
    sum.rows.forEach((r, k) => {
      const v = toNumber(r[vi]);
      if (!byName.has(names[k])) byName.set(names[k], []);
      byName.get(names[k])!.push(v);
    });
    groups = [...byName].map(([n, values]) => ({ name: n, values }));
  }
  groups = groups.filter((g) => g.name && !recipe.exclude.includes(g.name));
  // Order: control first, then the recipe's order, then file order.
  const rank = (n: string) => (n === recipe.control ? -1 : recipe.order.includes(n) ? recipe.order.indexOf(n) : recipe.order.length + groups.findIndex((g) => g.name === n));
  groups.sort((a, b) => rank(a.name) - rank(b.name));
  const columns = groups.map((g) => ({ id: tid(tableId, hash(g.name)), name: g.name, values: g.values }));
  const control = columns.find((c) => c.name === recipe.control);
  const t: ColumnTable = { id: tableId, kind: "column", name, columns, controlId: control?.id, import: { sourceId: source.id, recipe } };
  // Reading columns as groups with a label column: the labels become row titles (heat map rows).
  if (recipe.shape === "columns" && recipe.labelColumn !== undefined) {
    const li = recipe.labelColumn;
    t.rowNames = sum.rows.map((r) => applyRenames(recipe.cleanLabels ? cleanLabel(r[li] ?? "") : (r[li] ?? "").trim(), recipe.renames));
  }
  return { table: t, groups: columns.map((c) => c.name), control: control?.name };
}

/** A stable small number for a name, so a group keeps its id (and its colour) when the recipe changes. */
function hash(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h;
}

export interface Proposal {
  recipe: ImportRecipe;
  title: string;
  why: string;
}

const base = (p: Partial<ImportRecipe> & Pick<ImportRecipe, "shape" | "valueColumns" | "graphKind">): ImportRecipe => ({
  mergeReplicates: true,
  cleanLabels: true,
  renames: [],
  exclude: [],
  order: [],
  stats: "auto",
  ...p,
});

/**
 * Ways to read the file, best first. Only structurally different readings are
 * offered (graph type and measurement are chosen separately), so an obvious
 * file gets one proposal and an ambiguous one gets up to three.
 */
export function proposeRecipes(source: SourceFile): Proposal[] {
  const sum = summarize(source.text);
  const nums = sum.numericColumns;
  const out: Proposal[] = [];
  if (!nums.length) return out;
  const label = (i: number) => sum.columns[i].label;
  const groupsOf = (r: ImportRecipe) => applyRecipe(source, { ...r, control: undefined }, "probe", "probe").groups;
  const withControl = (r: ImportRecipe) => ({ ...r, control: guessControl(groupsOf(r)) });

  if (sum.labelColumn !== undefined) {
    const r1 = withControl(base({ shape: "rows", labelColumn: sum.labelColumn, valueColumns: [nums[0]], graphKind: "scatter", yTitle: label(nums[0]) }));
    const merged = groupsOf(r1).length;
    const separate = groupsOf({ ...r1, mergeReplicates: false }).length;
    out.push({
      recipe: r1,
      title: merged < separate ? "Samples grouped by name" : "One group per sample",
      why: merged < separate ? `Each row is a sample. Rows whose names differ only by a replicate number are pooled into ${merged} groups.` : "Each row is a sample, shown as its own group.",
    });
    if (merged < separate) out.push({ recipe: withControl({ ...r1, mergeReplicates: false }), title: "Every sample separately", why: `All ${separate} samples as their own groups, without pooling replicates.` });
    if (nums.length > 1 && merged === separate && separate > 1)
      out.push({ recipe: base({ shape: "columns", labelColumn: sum.labelColumn, valueColumns: nums, graphKind: "heatmap", stats: "none" }), title: "Heat map", why: `A grid of ${separate} samples by ${nums.length} measurements, one coloured cell each.` });
    if (nums.length > 1) out.push({ recipe: base({ shape: "columns", valueColumns: nums, graphKind: "scatter" }), title: "Measurements side by side", why: `Each of the ${nums.length} numeric columns becomes a group, pooling all samples.` });
  } else {
    const rc = withControl(base({ shape: "columns", valueColumns: nums, graphKind: "scatter" }));
    out.push({ recipe: rc, title: "Each column is a group", why: "Every numeric column is one group of replicate values." });
    const x = sum.rows.map((r) => toNumber(r[nums[0]]));
    const ascending = x.length > 2 && x.every((v, i) => v !== null && (i === 0 || v > (x[i - 1] as number)));
    if (nums.length > 1 && ascending)
      out.push({ recipe: base({ shape: "xy", xColumn: nums[0], valueColumns: nums.slice(1), graphKind: "xy", xTitle: label(nums[0]) }), title: `${label(nums[0])} as X`, why: "The first column rises steadily, so it may be a dose or time, with the other columns as Y." });
  }
  return out.slice(0, 3);
}
