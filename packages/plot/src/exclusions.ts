// Excluding values without deleting them.

import type { ColumnTable, DataTable, Exclusion, GroupedTable, XYTable } from "./model";

export const columnKey = (columnId: string, row: number) => `${columnId}:${row}`;
export const xyKey = (datasetId: string, replicate: number, row: number) => `${datasetId}:${replicate}:${row}`;

export function isExcluded(table: DataTable, key: string): Exclusion | undefined {
  return table.excluded?.find((e) => e.key === key);
}

/** Excludes the value if it is included, or puts it back if it is excluded. */
export function toggleExclusion<T extends DataTable>(table: T, key: string, reason?: string, now = new Date()): T {
  const list = table.excluded ?? [];
  const next = list.some((e) => e.key === key) ? list.filter((e) => e.key !== key) : [...list, { key, reason, at: now.toISOString() }];
  return { ...table, excluded: next.length ? next : undefined };
}

export function setExclusionReason<T extends DataTable>(table: T, key: string, reason: string): T {
  return { ...table, excluded: table.excluded?.map((e) => (e.key === key ? { ...e, reason } : e)) };
}

/** A copy of the table with excluded values blanked, for graphs and analyses. */
export function withoutExcluded<T extends DataTable>(table: T): T {
  if (!table.excluded?.length) return table;
  const keys = new Set(table.excluded.map((e) => e.key));
  if (table.kind === "column") {
    const t = table as ColumnTable;
    return { ...t, columns: t.columns.map((c) => ({ ...c, values: c.values.map((v, r) => (keys.has(columnKey(c.id, r)) ? null : v)) })) } as T;
  }
  const t = table as XYTable | GroupedTable;
  return {
    ...t,
    datasets: t.datasets.map((d) => ({ ...d, values: d.values.map((sub, k) => sub.map((v, r) => (keys.has(xyKey(d.id, k, r)) ? null : v))) })),
  } as T;
}

/** Plain-English description of where an excluded value sits, for the exclusion log. */
export function describeExclusion(table: DataTable, key: string): { where: string; value: number | null } {
  const parts = key.split(":");
  if (table.kind === "column") {
    const c = table.columns.find((x) => x.id === parts[0]);
    const r = Number(parts[1]);
    return { where: `${c?.name ?? "deleted column"}, row ${r + 1}`, value: c?.values[r] ?? null };
  }
  const d = table.datasets.find((x) => x.id === parts[0]);
  const k = Number(parts[1]);
  const r = Number(parts[2]);
  const row = table.kind === "grouped" && table.rowNames[r]?.trim() ? table.rowNames[r].trim() : `row ${r + 1}`;
  return { where: `${d?.name ?? "deleted data set"} Y${k + 1}, ${row}`, value: d?.values[k]?.[r] ?? null };
}
