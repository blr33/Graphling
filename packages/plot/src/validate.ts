// Checks a project file before it is opened. Project files can come from anyone,
// so anything that is drawn or shown is checked for the right type, and colours
// must be plain hex codes. Unknown or malformed parts are dropped, not trusted.
import type { Project } from "./model";
import { exactPageSize } from "./page";

const HEX = /^#[0-9a-fA-F]{3,8}$/;
const MAX_ITEMS = 10000;
const LAYOUTS = new Set(["datasetsAsGroups", "xAsGroups", "xAsRows", "groupsAsX", "columnsAsDatasets", "rowsAsCategories", "splitFirst", "splitLast", "oneCategory", "xAsCategories", "cellsAsGroups", "rowsAsX"]);
const LEGEND_POSITIONS = new Set(["right", "top", "free"]);
const MAX_REPLICATES = 1000;

const SCALES = new Set(["linear", "log10", "log2", "ln"]);
const TICK_FORMATS = new Set(["auto", "number", "power", "exponent"]);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, MAX_ITEMS) : []);

/** Walks every value: drops non-hex strings in colour fields, non-finite numbers and prototype keys. */
function clean(v: unknown, key = ""): unknown {
  if (Array.isArray(v)) return v.slice(0, 1_000_000).map((x) => clean(x, key));
  if (isObj(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      const c = clean(x, k);
      if (c !== undefined) out[k] = c;
    }
    return out;
  }
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    if (/color$/i.test(key)) return HEX.test(v) ? v : undefined;
    return v.length > 100_000 ? v.slice(0, 100_000) : v;
  }
  if (typeof v === "boolean" || v === null) return v;
  return undefined;
}

/** Parses and checks a saved project. Throws a plain-English error if it is not one. */
export function parseProject(text: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("The file is not a readable project (it is not valid JSON).");
  }
  if (!isObj(raw) || (raw.format !== "graphling-project" && raw.format !== "facet-project")) throw new Error("This is not a Graphling project file.");
  const p = clean(raw) as Record<string, unknown>;
  const tables = arr(p.tables).filter((t): t is Record<string, unknown> => isObj(t) && typeof t.id === "string" && (t.kind === "column" || t.kind === "xy" || t.kind === "grouped"));
  for (const t of tables) {
    if (t.kind === "column") {
      t.columns = arr(t.columns).filter((c) => isObj(c) && typeof c.id === "string" && Array.isArray(c.values));
      if (t.rowNames !== undefined) t.rowNames = arr(t.rowNames).map((x) => (typeof x === "string" ? x : ""));
    }
    else {
      if (t.kind === "grouped") t.rowNames = arr(t.rowNames).map((x) => (typeof x === "string" ? x : ""));
      else if (!Array.isArray(t.x)) t.x = [];
      t.datasets = arr(t.datasets).filter((d) => isObj(d) && typeof d.id === "string" && Array.isArray(d.values) && d.values.every(Array.isArray));
      if (typeof t.replicates !== "number" || t.replicates < 1) t.replicates = 1;
      t.replicates = Math.min(MAX_REPLICATES, Math.round(t.replicates as number));
    }
    if (t.excluded !== undefined)
      t.excluded = arr(t.excluded)
        .filter((e) => isObj(e) && typeof e.key === "string")
        .map((e) => {
          const x = e as Record<string, unknown>;
          return { key: x.key, at: typeof x.at === "string" ? x.at : "", ...(typeof x.reason === "string" ? { reason: x.reason } : {}) };
        });
    if (typeof t.name !== "string") t.name = "Data";
    if (t.derived !== undefined) {
      const d = t.derived as Record<string, unknown> | undefined;
      const ok = isObj(d) && typeof d.fromId === "string" && typeof d.layout === "string" && LAYOUTS.has(d.layout);
      if (ok) t.derived = { fromId: d.fromId, layout: d.layout, at: typeof d.at === "string" ? d.at : "" };
      else delete t.derived;
    }
  }
  const ids = new Set(tables.map((t) => t.id));
  const analyses = arr(p.analyses).filter((a) => isObj(a) && typeof a.id === "string" && ids.has(a.tableId as string) && isObj(a.options));
  const graphs = arr(p.graphs).filter((g) => isObj(g) && typeof g.id === "string" && ids.has(g.tableId as string) && isObj(g.xAxis) && isObj(g.yAxis));
  for (const g of graphs as Record<string, unknown>[]) {
    if (!isObj(g.series)) g.series = {};
    for (const ax of [g.xAxis, g.yAxis] as Record<string, unknown>[]) {
      if (!SCALES.has(ax.scale as string)) ax.scale = "linear";
      if (ax.tickFormat !== undefined && !TICK_FORMATS.has(ax.tickFormat as string)) delete ax.tickFormat;
    }
    if (g.legend !== undefined) {
      const l = g.legend;
      if (!isObj(l) || !LEGEND_POSITIONS.has(l.position as string)) delete g.legend;
      else {
        if (typeof l.show !== "boolean") delete l.show;
        for (const k of ["x", "y"]) if (typeof l[k] !== "number") delete l[k];
      }
    }
    if (g.heatmap !== undefined && !isObj(g.heatmap)) delete g.heatmap;
  }
  const sources = arr(p.sources).filter((x) => isObj(x) && typeof x.id === "string" && typeof x.name === "string" && typeof x.text === "string");
  const layouts = arr(p.layouts).filter((l) => isObj(l) && typeof l.id === "string" && Array.isArray(l.items));
  for (const l of layouts as Record<string, unknown>[]) if (typeof l.width === "number" && typeof l.height === "number") Object.assign(l, exactPageSize({ width: l.width, height: l.height }));
  return {
    format: "graphling-project",
    version: 1,
    name: typeof p.name === "string" ? p.name : "Untitled",
    tables,
    analyses,
    graphs,
    layouts,
    sources,
  } as unknown as Project;
}
