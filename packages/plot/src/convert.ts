// Rearranging a table into the other kind of table, so any graph type can be drawn from any data.
// The original table is never changed: conversion makes a new table that records where it came from.

import type { Cell, ColumnTable, ConvertLayout, DataTable, Exclusion, GraphKind, GroupedTable, XYTable } from "./model";
import { columnKey, xyKey } from "./exclusions";
import { groupedRowName, groupedRows, splitNames } from "./grouped";
import { uid } from "./templates";

/** The kind of table a graph type is drawn from. */
export const tableKindFor = (k: GraphKind): DataTable["kind"] => (k === "xy" ? "xy" : k === "groupedDot" || k === "groupedBar" ? "grouped" : "column");

/** True when a graph of this type cannot be drawn from the table as it is. */
export const needsConversion = (t: DataTable, k: GraphKind): boolean => t.kind !== tableKindFor(k);

export interface ConvertOption {
  layout: ConvertLayout;
  label: string;
  /** One plain-English sentence on what the new table holds. */
  detail: string;
}

const fmt = (v: Cell) => (v === null ? "" : String(+v.toPrecision(6)));

/** What each kind of table needs, in one sentence, for the conversion prompt. */
export function layoutNeeds(k: GraphKind): string {
  if (k === "heatmap") return "A heat map is drawn from a column table: one column per condition, with row titles down the side, and one value in each cell.";
  if (k === "xy") return "An XY graph is drawn from an XY table: a numeric X column, with one or more data sets of Y values (and their replicates) beside it.";
  if (k === "groupedDot" || k === "groupedBar") return "A grouped graph is drawn from a grouped table: categories down the side (the X axis) and groups across the top (the colours in the legend), with replicates side by side.";
  return "This graph type is drawn from a column table: one column per group, each holding that group's values.";
}

/**
 * The ways this table can be rearranged for the graph type, best first.
 * Returns an empty list when no conversion is needed.
 */
export function convertOptions(t: DataTable, k: GraphKind): ConvertOption[] {
  if (!needsConversion(t, k)) return [];
  const to = tableKindFor(k);
  if (to === "grouped") return toGroupedOptions(t);
  if (t.kind === "grouped") {
    if (to === "xy") return [{ layout: "rowsAsX", label: "Categories as X positions", detail: "Each row becomes one X position (its title if every title is a number, otherwise 1, 2, 3). Groups stay as data sets, with their replicates." }];
    const cells: ConvertOption = { layout: "cellsAsGroups", label: "One group per combination", detail: `Each category and group becomes its own group, such as “${groupedRowName(t, 0)}: ${t.datasets[0]?.name ?? "Group A"}”.` };
    const pooled: ConvertOption = { layout: "datasetsAsGroups", label: "One group per legend entry", detail: "Each group holds all of its values, pooled across the categories." };
    const rows: ConvertOption = { layout: "xAsRows", label: "Categories as row titles", detail: "Each category becomes a row and each group a column; each cell holds the mean of its replicates." };
    return k === "heatmap" ? [rows, cells, pooled] : [cells, pooled, rows];
  }
  if (t.kind === "xy") {
    const sets = t.datasets.length;
    const byDataset: ConvertOption = { layout: "datasetsAsGroups", label: "One group per data set", detail: `Each data set becomes a group holding all of its Y values (${sets} group${sets === 1 ? "" : "s"}). X is set aside.` };
    const byX: ConvertOption = { layout: "xAsGroups", label: "One group per X value", detail: `Each X value becomes a group holding every Y value at that X (${t.x.length} groups), for example one group per dose.` };
    const rows: ConvertOption = { layout: "xAsRows", label: "X values as row titles", detail: "Each X value becomes a row title and each data set a column; each cell holds the mean of that row's replicates." };
    if (k === "heatmap") return [rows, byDataset, byX];
    return sets > 1 ? [byDataset, byX, rows] : [byX, byDataset, rows];
  }
  const numericNames = t.columns.length > 0 && t.columns.every((c) => Number.isFinite(Number(c.name.trim())) && c.name.trim() !== "");
  return [
    { layout: "groupsAsX", label: "Each group at one X position", detail: numericNames ? "Group names are numbers, so they become the X values; each group's values become replicates at its X." : "Groups are placed at X = 1, 2, 3 in table order; each group's values become replicates at its X." },
    { layout: "columnsAsDatasets", label: "Each group as a data set", detail: "Each group becomes a data set, plotted against its row number (or row title, if the titles are numbers)." },
  ];
}

const quote = (names: string[]) => names.slice(0, 3).map((n) => `“${n}”`).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");

/** Ways to read a table as grouped data, the best supported by its titles first. */
function toGroupedOptions(t: DataTable): ConvertOption[] {
  if (t.kind !== "column") return [{ layout: "xAsCategories", label: "Each X value as a category", detail: "X values become evenly spaced categories along the X axis. Data sets stay as the groups in the legend, with their replicates." }];
  const names = t.columns.map((c) => c.name);
  const out: ConvertOption[] = [];
  const cats = rowCategories(t);
  const rows: ConvertOption | null = cats && { layout: "rowsAsCategories", label: "Row titles on the X axis, columns in the legend", detail: `X axis: ${quote(cats.names)}. Legend: ${quote(names)}.${cats.repeated ? " Rows with the same title become replicates." : ""}` };
  // Repeated row titles are a clear sign of grouped data; unique ones often only number the samples.
  if (rows && cats?.repeated) out.push(rows);
  const split = splitNames(names);
  if (split) {
    out.push({ layout: "splitFirst", label: "Split the column titles, first part on the X axis", detail: `X axis: ${quote(split.first)}. Legend: ${quote(split.last)}.` });
    out.push({ layout: "splitLast", label: "Split the column titles, last part on the X axis", detail: `X axis: ${quote(split.last)}. Legend: ${quote(split.first)}.` });
  }
  if (rows && !cats?.repeated) out.push(rows);
  out.push({ layout: "oneCategory", label: "All groups side by side, named in the legend", detail: `Each column stays a group (${quote(names)}). You can add categories in the new table.` });
  return out;
}

/** Row titles as categories. A blank title continues the one above it, as in a merged spreadsheet cell. */
function rowCategories(t: ColumnTable): { names: string[]; of: string[]; repeated: boolean } | null {
  if (!t.rowNames?.some((n) => n.trim())) return null;
  const n = Math.max(0, ...t.columns.map((c) => c.values.length));
  let last = "";
  const of = Array.from({ length: n }, (_, r) => (last = t.rowNames![r]?.trim() || last || `Row ${r + 1}`));
  const used = of.filter((_, r) => t.columns.some((c) => (c.values[r] ?? null) !== null));
  const names = [...new Set(used)];
  return names.length ? { names, of, repeated: names.length < used.length } : null;
}

/** What each kind of table is called in a sentence. */
export const TABLE_WORD: Record<DataTable["kind"], string> = { column: "column table", xy: "XY table", grouped: "grouped table" };
export const aTable = (k: DataTable["kind"]) => `${k === "xy" ? "an" : "a"} ${TABLE_WORD[k]}`;

/** The kind of table each layout makes. */
const LAYOUT_MAKES: Record<ConvertLayout, DataTable["kind"]> = {
  datasetsAsGroups: "column",
  xAsGroups: "column",
  xAsRows: "column",
  cellsAsGroups: "column",
  groupsAsX: "xy",
  columnsAsDatasets: "xy",
  rowsAsX: "xy",
  rowsAsCategories: "grouped",
  splitFirst: "grouped",
  splitLast: "grouped",
  oneCategory: "grouped",
  xAsCategories: "grouped",
};

/** Name for a converted table: the original's name and the new kind. */
export const convertedName = (t: DataTable, to: DataTable["kind"]) => `${t.name} (as ${TABLE_WORD[to]})`;

/**
 * Makes a new table from `t`, rearranged by `layout`. Excluded values stay excluded in the new table.
 * `keepId` and `keepIds` let a rebuilt table keep its own id and column or data set ids,
 * so graphs and group selections that point at it still work.
 */
export function convertTable(t: DataTable, layout: ConvertLayout, opts: { keepId?: string; keepIds?: string[]; now?: Date } = {}): DataTable {
  const ids = opts.keepIds ?? [];
  const id = (i: number, prefix: string) => ids[i] ?? uid(prefix);
  const derived = { fromId: t.id, layout, at: (opts.now ?? new Date()).toISOString() };
  const name = convertedName(t, LAYOUT_MAKES[layout]);
  const tableId = opts.keepId ?? uid("t");
  const excluded = new Set((t.excluded ?? []).map((e) => e.key));
  const reason = new Map((t.excluded ?? []).map((e) => [e.key, e]));
  const carry = (from: string, to: string, out: Exclusion[]) => {
    const e = reason.get(from);
    if (e) out.push({ ...e, key: to });
  };

  if (LAYOUT_MAKES[layout] === "grouped") {
    const head = { id: tableId, kind: "grouped" as const, name, derived };
    if (t.kind === "column") return columnToGrouped(t, layout, head, id, carry);
    if (t.kind === "xy" && layout === "xAsCategories") {
      const out: Exclusion[] = [];
      const datasets = t.datasets.map((d, i) => {
        const did = id(i, "d");
        d.values.forEach((sub, k) => sub.forEach((_, r) => carry(xyKey(d.id, k, r), xyKey(did, k, r), out)));
        return { id: did, name: d.name, values: d.values.map((v) => [...v]) };
      });
      return finish<GroupedTable>({ ...head, rowNames: t.x.map((x, r) => (x === null ? (t.datasets.some((d) => d.values.some((v) => (v[r] ?? null) !== null)) ? `Row ${r + 1}` : "") : fmt(x))), replicates: t.replicates, datasets }, out);
    }
  }

  if (t.kind === "grouped" && layout === "rowsAsX") {
    const out: Exclusion[] = [];
    const n = groupedRows(t);
    const titles = Array.from({ length: n }, (_, r) => t.rowNames[r]?.trim() ?? "");
    const numeric = n > 0 && titles.every((s) => s !== "" && Number.isFinite(Number(s)));
    const datasets = t.datasets.map((d, i) => {
      const did = id(i, "d");
      d.values.forEach((sub, k) => sub.forEach((_, r) => carry(xyKey(d.id, k, r), xyKey(did, k, r), out)));
      return { id: did, name: d.name, values: d.values.map((v) => v.slice(0, n)) };
    });
    return finish<XYTable>({ id: tableId, kind: "xy", name, xTitle: numeric ? "" : "Category", x: titles.map((s, r) => (numeric ? Number(s) : r + 1)), replicates: t.replicates, datasets, derived }, out);
  }

  if (t.kind !== "column") {
    const allowed: ConvertLayout[] = t.kind === "xy" ? ["datasetsAsGroups", "xAsGroups", "xAsRows"] : ["datasetsAsGroups", "cellsAsGroups", "xAsRows"];
    if (!allowed.includes(layout)) throw new Error(`${t.kind === "xy" ? "An XY" : "A grouped"} table cannot be converted with the layout "${layout}".`);
    const out: Exclusion[] = [];
    const rows = t.kind === "xy" ? t.x.length : groupedRows(t);
    const rowName = (r: number) => (t.kind === "grouped" ? groupedRowName(t, r) : t.x[r] === null ? `Row ${r + 1}` : fmt(t.x[r]));
    const reps = (d: XYTable["datasets"][number]) => d.values.length;
    if (layout === "cellsAsGroups") {
      const columns: ColumnTable["columns"] = [];
      for (let r = 0; r < rows; r++)
        t.datasets.forEach((d) => {
          const values = d.values.map((v) => v[r] ?? null);
          const cid = id(columns.length, "c");
          values.forEach((_, k) => carry(xyKey(d.id, k, r), columnKey(cid, k), out));
          columns.push({ id: cid, name: `${rowName(r)}: ${d.name}`, values });
        });
      return finish({ id: tableId, kind: "column", name, columns, derived }, out);
    }
    if (layout === "datasetsAsGroups") {
      const columns = t.datasets.map((d, i) => {
        const cid = id(i, "c");
        const values: Cell[] = [];
        for (let r = 0; r < rows; r++)
          for (let k = 0; k < reps(d); k++) {
            const v = d.values[k]?.[r] ?? null;
            if (v === null) continue;
            carry(xyKey(d.id, k, r), columnKey(cid, values.length), out);
            values.push(v);
          }
        return { id: cid, name: d.name, values };
      });
      return finish({ id: tableId, kind: "column", name, columns, derived }, out);
    }
    if (layout === "xAsGroups") {
      const columns = Array.from({ length: rows }, (_, r) => {
        const cid = id(r, "c");
        const values: Cell[] = [];
        for (const d of t.datasets)
          for (let k = 0; k < reps(d); k++) {
            const v = d.values[k]?.[r] ?? null;
            if (v === null) continue;
            carry(xyKey(d.id, k, r), columnKey(cid, values.length), out);
            values.push(v);
          }
        return { id: cid, name: rowName(r), values };
      });
      return finish({ id: tableId, kind: "column", name, columns, derived }, out);
    }
    // xAsRows: means of the replicates that are not excluded.
    const columns = t.datasets.map((d, i) => ({
      id: id(i, "c"),
      name: d.name,
      values: Array.from({ length: rows }, (_, r) => {
        const vals: number[] = [];
        for (let k = 0; k < reps(d); k++) {
          const v = d.values[k]?.[r] ?? null;
          if (v !== null && !excluded.has(xyKey(d.id, k, r))) vals.push(v);
        }
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      }),
    }));
    const rowNames = Array.from({ length: rows }, (_, r) => rowName(r));
    return { id: tableId, kind: "column", name, columns, rowNames, derived };
  }

  if (layout !== "groupsAsX" && layout !== "columnsAsDatasets") throw new Error(`A column table cannot be converted with the layout "${layout}".`);
  const out: Exclusion[] = [];
  const n = Math.max(0, ...t.columns.map((c) => c.values.length));
  if (layout === "groupsAsX") {
    const numeric = t.columns.length > 0 && t.columns.every((c) => c.name.trim() !== "" && Number.isFinite(Number(c.name.trim())));
    const did = id(0, "d");
    const replicates = Math.max(1, n);
    const values: Cell[][] = Array.from({ length: replicates }, (_, k) =>
      t.columns.map((c, i) => {
        const v = c.values[k] ?? null;
        if (v !== null) carry(columnKey(c.id, k), xyKey(did, k, i), out);
        return v;
      }),
    );
    const xy: XYTable = {
      id: tableId,
      kind: "xy",
      name,
      xTitle: numeric ? "" : "Group",
      x: t.columns.map((c, i) => (numeric ? Number(c.name.trim()) : i + 1)),
      replicates,
      datasets: [{ id: did, name: t.name, values }],
      derived,
    };
    return finish(xy, out);
  }
  const rowNumeric = !!t.rowNames?.length && t.rowNames.slice(0, n).every((s) => s.trim() !== "" && Number.isFinite(Number(s.trim())));
  const datasets = t.columns.map((c, i) => {
    const did = id(i, "d");
    const vals = Array.from({ length: n }, (_, r) => {
      const v = c.values[r] ?? null;
      if (v !== null) carry(columnKey(c.id, r), xyKey(did, 0, r), out);
      return v;
    });
    return { id: did, name: c.name, values: [vals] };
  });
  const xy: XYTable = {
    id: tableId,
    kind: "xy",
    name,
    xTitle: rowNumeric ? "" : "Row",
    x: Array.from({ length: n }, (_, r) => (rowNumeric ? Number(t.rowNames![r].trim()) : r + 1)),
    replicates: 1,
    datasets,
    derived,
  };
  return finish(xy, out);
}

/** Puts each value of a column table into the category and group its titles name. */
function columnToGrouped(t: ColumnTable, layout: ConvertLayout, head: Pick<GroupedTable, "id" | "kind" | "name" | "derived">, id: (i: number, prefix: string) => string, carry: (from: string, to: string, out: Exclusion[]) => void): GroupedTable {
  const cats = layout === "rowsAsCategories" ? rowCategories(t) : null;
  const split = layout === "splitFirst" || layout === "splitLast" ? splitNames(t.columns.map((c) => c.name)) : null;
  // Titles that can no longer be split (after an edit) fall back to one category holding every group.
  const xPart = layout === "splitLast" ? 1 : 0;
  const rowNames = cats ? cats.names : split ? (xPart ? split.last : split.first) : ["All"];
  const groups = split ? (xPart ? split.first : split.last) : t.columns.map((c) => c.name);
  const cells = groups.map(() => rowNames.map(() => [] as { v: number; from: string }[]));
  t.columns.forEach((c, i) => {
    const g = split ? groups.indexOf(split.parts[i][1 - xPart]) : i;
    c.values.forEach((v, r) => {
      if (v === null) return;
      const row = cats ? rowNames.indexOf(cats.of[r]) : split ? rowNames.indexOf(split.parts[i][xPart]) : 0;
      cells[g][row].push({ v, from: columnKey(c.id, r) });
    });
  });
  const replicates = Math.max(1, ...cells.flat().map((c) => c.length));
  const out: Exclusion[] = [];
  const datasets = groups.map((name, g) => {
    const did = id(g, "d");
    cells[g].forEach((cell, r) => cell.forEach((x, k) => carry(x.from, xyKey(did, k, r), out)));
    return { id: did, name, values: Array.from({ length: replicates }, (_, k) => rowNames.map((_, r) => cells[g][r][k]?.v ?? null)) };
  });
  return finish<GroupedTable>({ ...head, rowNames, replicates, datasets }, out);
}

function finish<T extends DataTable>(t: T, excluded: Exclusion[]): T {
  return excluded.length ? { ...t, excluded } : t;
}

/** Ids of a table's columns or data sets, in order, so a rebuild can keep them. */
export const seriesIds = (t: DataTable): string[] => (t.kind === "column" ? t.columns.map((c) => c.id) : t.datasets.map((d) => d.id));

/** Rebuilds a converted table from its original (after the original changed, or to try another layout). */
export function rebuildConverted(converted: DataTable, original: DataTable, layout = converted.derived?.layout): DataTable {
  if (!layout) throw new Error("This table was not made by converting another table.");
  const sameLayout = layout === converted.derived?.layout;
  const next = convertTable(original, layout, { keepId: converted.id, keepIds: sameLayout ? seriesIds(converted) : [] });
  return { ...next, name: converted.name };
}

/** A short plain-English label for a layout, for the table's banner. */
export function layoutLabel(layout: ConvertLayout): string {
  return {
    datasetsAsGroups: "one group per data set",
    xAsGroups: "one group per X value",
    xAsRows: "X values as row titles",
    groupsAsX: "each group at one X position",
    columnsAsDatasets: "each group as a data set",
    rowsAsCategories: "row titles on the X axis",
    splitFirst: "column titles split, first part on the X axis",
    splitLast: "column titles split, last part on the X axis",
    oneCategory: "all groups side by side",
    xAsCategories: "each X value as a category",
    cellsAsGroups: "one group per combination",
    rowsAsX: "categories as X positions",
  }[layout];
}

/** The layouts a converted table could be rebuilt with: those that make the same kind of table from this original. */
export function layoutsFrom(original: DataTable, current: ConvertLayout): ConvertLayout[] {
  const to = LAYOUT_MAKES[current];
  const options = convertOptions(original, to === "xy" ? "xy" : to === "grouped" ? "groupedDot" : "scatter").map((o) => o.layout);
  return options.includes(current) ? options : [current, ...options];
}

/** True when two tables hold the same values, names and exclusions (ids and dates ignored). */
export function sameContent(a: DataTable, b: DataTable): boolean {
  const strip = (t: DataTable) => {
    const ex = (t.excluded ?? []).map((e) => e.key.replace(/^[^:]*/, (id) => String(seriesIds(t).indexOf(id)))).sort();
    return t.kind === "column"
      ? JSON.stringify(["c", t.columns.map((c) => [c.name, c.values]), t.rowNames ?? null, ex])
      : JSON.stringify([t.kind, ...(t.kind === "xy" ? [t.x, t.xTitle] : [t.rowNames]), t.datasets.map((d) => [d.name, d.values]), ex]);
  };
  return a.kind === b.kind && strip(a) === strip(b);
}
