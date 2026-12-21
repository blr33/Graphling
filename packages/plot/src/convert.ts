// Rearranging a table into the other kind of table, so any graph type can be drawn from any data.
// The original table is never changed: conversion makes a new table that records where it came from.

import type { Cell, ColumnTable, ConvertLayout, DataTable, Exclusion, GraphKind, XYTable } from "./model";
import { columnKey, xyKey } from "./exclusions";
import { uid } from "./templates";

/** The kind of table a graph type is drawn from. */
export const tableKindFor = (k: GraphKind): "column" | "xy" => (k === "xy" ? "xy" : "column");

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
  return "This graph type is drawn from a column table: one column per group, each holding that group's values.";
}

/**
 * The ways this table can be rearranged for the graph type, best first.
 * Returns an empty list when no conversion is needed.
 */
export function convertOptions(t: DataTable, k: GraphKind): ConvertOption[] {
  if (!needsConversion(t, k)) return [];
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

const KIND_WORD = { column: "column table", xy: "XY table" } as const;

/** Name for a converted table: the original's name and the new kind. */
export const convertedName = (t: DataTable) => `${t.name} (as ${KIND_WORD[t.kind === "xy" ? "column" : "xy"]})`;

/**
 * Makes a new table from `t`, rearranged by `layout`. Excluded values stay excluded in the new table.
 * `keepId` and `keepIds` let a rebuilt table keep its own id and column or data set ids,
 * so graphs and group selections that point at it still work.
 */
export function convertTable(t: DataTable, layout: ConvertLayout, opts: { keepId?: string; keepIds?: string[]; now?: Date } = {}): DataTable {
  const ids = opts.keepIds ?? [];
  const id = (i: number, prefix: string) => ids[i] ?? uid(prefix);
  const derived = { fromId: t.id, layout, at: (opts.now ?? new Date()).toISOString() };
  const name = convertedName(t);
  const tableId = opts.keepId ?? uid("t");
  const excluded = new Set((t.excluded ?? []).map((e) => e.key));
  const reason = new Map((t.excluded ?? []).map((e) => [e.key, e]));
  const carry = (from: string, to: string, out: Exclusion[]) => {
    const e = reason.get(from);
    if (e) out.push({ ...e, key: to });
  };

  if (t.kind === "xy") {
    if (layout !== "datasetsAsGroups" && layout !== "xAsGroups" && layout !== "xAsRows") throw new Error(`An XY table cannot be converted with the layout "${layout}".`);
    const out: Exclusion[] = [];
    const rows = t.x.length;
    const reps = (d: XYTable["datasets"][number]) => d.values.length;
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
      const columns = t.x.map((x, r) => {
        const cid = id(r, "c");
        const values: Cell[] = [];
        for (const d of t.datasets)
          for (let k = 0; k < reps(d); k++) {
            const v = d.values[k]?.[r] ?? null;
            if (v === null) continue;
            carry(xyKey(d.id, k, r), columnKey(cid, values.length), out);
            values.push(v);
          }
        return { id: cid, name: x === null ? `Row ${r + 1}` : fmt(x), values };
      });
      return finish({ id: tableId, kind: "column", name, columns, derived }, out);
    }
    // xAsRows: means of the replicates that are not excluded.
    const columns = t.datasets.map((d, i) => ({
      id: id(i, "c"),
      name: d.name,
      values: t.x.map((_, r) => {
        const vals: number[] = [];
        for (let k = 0; k < reps(d); k++) {
          const v = d.values[k]?.[r] ?? null;
          if (v !== null && !excluded.has(xyKey(d.id, k, r))) vals.push(v);
        }
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      }),
    }));
    const rowNames = t.x.map((x, r) => (x === null ? `Row ${r + 1}` : fmt(x)));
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

function finish<T extends ColumnTable | XYTable>(t: T, excluded: Exclusion[]): T {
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
  }[layout];
}

/** The layouts a converted table could be rebuilt with (same direction as its current one). */
export function layoutsFrom(original: DataTable): ConvertLayout[] {
  return original.kind === "xy" ? ["datasetsAsGroups", "xAsGroups", "xAsRows"] : ["groupsAsX", "columnsAsDatasets"];
}

/** True when two tables hold the same values, names and exclusions (ids and dates ignored). */
export function sameContent(a: DataTable, b: DataTable): boolean {
  const strip = (t: DataTable) => {
    const ex = (t.excluded ?? []).map((e) => e.key.replace(/^[^:]*/, (id) => String(seriesIds(t).indexOf(id)))).sort();
    return t.kind === "column"
      ? JSON.stringify(["c", t.columns.map((c) => [c.name, c.values]), t.rowNames ?? null, ex])
      : JSON.stringify(["xy", t.x, t.xTitle, t.datasets.map((d) => [d.name, d.values]), ex]);
  };
  return a.kind === b.kind && strip(a) === strip(b);
}
