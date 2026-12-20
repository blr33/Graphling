// Opens GraphPad Prism data files: .pzfx (Prism 5–9, XML) and .prism (Prism 10, a ZIP of JSON and CSV).
// Only data tables are read; Prism graphs, analyses and layouts are not.
//
// The .prism layout (document.json, data/sheets/<uid>/sheet.json, data/sets/<uid>.json,
// data/tables/<uid>/data.csv) follows SigCurve's reader
// (github.com/jameshyojaelee/SigCurve, MIT licence, © James Lee). Prism does not
// publish either format, so unusual files may not open fully; every skipped part is
// reported as a warning.

import { strFromU8, unzipSync } from "fflate";
import { parseDelimited, toNumber } from "./csvimport";
import { columnKey, xyKey } from "./exclusions";
import { newAnalysis, newGraph, uid } from "./templates";
import type { Analysis, Cell, ColumnTable, DataTable, Exclusion, GraphSpec, XYTable } from "./model";

export interface PrismImport {
  tables: DataTable[];
  /** .prism only: one graph per Prism graph, with its title, linked to its table. Prism's formatting is not read. */
  graphs?: GraphSpec[];
  /** .prism only: Prism analyses that Graphling can re-run on their data. */
  analyses?: Analysis[];
  warnings: string[];
}

// ------------------------------------------------------------------ small XML reader

interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** A small, non-validating XML parser: elements, attributes, text and CDATA. No entities beyond the standard five are expanded. */
export function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt < 0) {
      stack[stack.length - 1].text += decode(src.slice(i));
      break;
    }
    if (lt > i) stack[stack.length - 1].text += decode(src.slice(i, lt));
    if (src.startsWith("<!--", lt)) {
      const e = src.indexOf("-->", lt);
      i = e < 0 ? src.length : e + 3;
    } else if (src.startsWith("<![CDATA[", lt)) {
      const e = src.indexOf("]]>", lt);
      stack[stack.length - 1].text += src.slice(lt + 9, e < 0 ? src.length : e);
      i = e < 0 ? src.length : e + 3;
    } else if (src[lt + 1] === "?" || src[lt + 1] === "!") {
      const e = src.indexOf(">", lt);
      i = e < 0 ? src.length : e + 1;
    } else if (src[lt + 1] === "/") {
      const e = src.indexOf(">", lt);
      const name = src.slice(lt + 2, e).trim();
      // Close up to the matching element (tolerates unclosed children).
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) {
          stack.length = k;
          break;
        }
      }
      i = e < 0 ? src.length : e + 1;
    } else {
      // Find the end of the tag, ignoring ">" inside quoted attribute values.
      let e = lt + 1;
      let q = "";
      for (; e < src.length; e++) {
        const c = src[e];
        if (q) {
          if (c === q) q = "";
        } else if (c === '"' || c === "'") q = c;
        else if (c === ">") break;
      }
      let body = src.slice(lt + 1, e);
      const selfClose = body.endsWith("/");
      if (selfClose) body = body.slice(0, -1);
      const m = /^([^\s/>]+)/.exec(body);
      const node: XmlNode = { name: m ? m[1] : "", attrs: {}, children: [], text: "" };
      const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let a: RegExpExecArray | null;
      while ((a = re.exec(body))) node.attrs[a[1]] = decode(a[3] ?? a[4] ?? "");
      stack[stack.length - 1].children.push(node);
      if (!selfClose) stack.push(node);
      i = e + 1;
    }
  }
  return root;
}

const kids = (n: XmlNode | undefined, name: string) => (n ? n.children.filter((c) => c.name === name) : []);
const kid = (n: XmlNode | undefined, name: string) => kids(n, name)[0];
const allText = (n: XmlNode | undefined): string => (n ? n.text + n.children.map(allText).join("") : "");
const walk = (n: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] => {
  for (const c of n.children) {
    if (c.name === name) out.push(c);
    else walk(c, name, out);
  }
  return out;
};

// ------------------------------------------------------------------ shared table building

interface Grid {
  title: string;
  kind: string; // normalised: xy, column, grouped, contingency, survival, partsofwhole, multiplevariables, nested
  /** Values are raw replicates (true) or a summary such as mean/SD/N (false). */
  replicates: boolean;
  formatName: string;
  rowTitles?: string[];
  x?: Cell[];
  xTitle?: string;
  sets: { title: string; subs: { values: Cell[]; excluded: boolean[] }[] }[];
}

function normKind(raw: string | undefined, hasX: boolean): string {
  const s = (raw ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (s === "xy") return "xy";
  if (s === "twoway" || s === "grouped") return "grouped";
  if (s === "oneway" || s === "column") return "column";
  if (["contingency", "survival", "partsofwhole", "multiplevariables", "nested"].includes(s)) return s;
  return hasX ? "xy" : "column";
}

/** Rows up to the last one holding a value, an X or a row title (Prism pads tables with empty rows). */
const longest = (g: Grid) => {
  const n = Math.max(0, g.x?.length ?? 0, g.rowTitles?.length ?? 0, ...g.sets.flatMap((s) => s.subs.map((x) => x.values.length)));
  let last = n;
  while (last > 0 && (g.x?.[last - 1] ?? null) === null && !(g.rowTitles?.[last - 1] ?? "").trim() && g.sets.every((s) => s.subs.every((x) => (x.values[last - 1] ?? null) === null))) last--;
  return last;
};
const pad = <T,>(a: T[], n: number, fill: T) => [...a, ...Array.from({ length: Math.max(0, n - a.length) }, () => fill)];

function gridToTables(g: Grid, warnings: string[]): DataTable[] {
  const at = new Date().toISOString();
  const note = (msg: string) => warnings.push(`“${g.title}”: ${msg}`);
  if (g.kind === "survival") {
    note("survival tables are not supported yet, so it was skipped.");
    return [];
  }
  let sets = g.sets;
  if (!g.replicates) {
    note(`holds ${g.formatName || "summary"} values (such as mean, SD and N). Graphling imported only the first value of each (the mean); the error values were left out.`);
    sets = sets.map((s) => ({ ...s, subs: s.subs.slice(0, 1) }));
  }
  const n = longest(g);

  // An XY table with no X values but with row titles is a list of named conditions: one group per row.
  if (g.kind === "xy" && !(g.x ?? []).some((v) => v !== null) && (g.rowTitles ?? []).some((t) => t.trim())) {
    note("its X column is empty, so each row became a group named by its row title.");
    const columns: ColumnTable["columns"] = [];
    const excluded: Exclusion[] = [];
    for (let r = 0; r < n; r++) {
      for (const s of sets) {
        const id = uid("c");
        const values: Cell[] = [];
        s.subs.forEach((sub) => {
          const v = sub.values[r] ?? null;
          if (v === null) return;
          if (sub.excluded[r]) excluded.push({ key: columnKey(id, values.length), reason: "Excluded in Prism", at });
          values.push(v);
        });
        if (!values.length) continue;
        const rowName = g.rowTitles?.[r]?.replace(/\s+/g, " ").trim() || `Row ${r + 1}`;
        columns.push({ id, name: sets.length > 1 ? `${rowName}: ${s.title}` : rowName, values });
      }
    }
    return [{ id: uid("t"), kind: "column", name: g.title, columns, ...(excluded.length ? { excluded } : {}) }];
  }

  if (g.kind === "xy") {
    const R = Math.max(1, ...sets.map((s) => s.subs.length));
    const excluded: Exclusion[] = [];
    const datasets = sets.map((s, si) => {
      const id = uid("d");
      const values = Array.from({ length: R }, (_, k) => pad(s.subs[k]?.values ?? [], n, null as Cell));
      s.subs.forEach((sub, k) => sub.excluded.forEach((ex, r) => ex && excluded.push({ key: xyKey(id, k, r), reason: "Excluded in Prism", at })));
      return { id, name: s.title || `Data set ${String.fromCharCode(65 + si)}`, values };
    });
    const t: XYTable = { id: uid("t"), kind: "xy", name: g.title, xTitle: g.xTitle || "X", x: pad(g.x ?? [], n, null), replicates: R, datasets, ...(excluded.length ? { excluded } : {}) };
    return [t];
  }

  const columns: ColumnTable["columns"] = [];
  const excluded: Exclusion[] = [];
  const titles = g.rowTitles && g.rowTitles.some((t) => t.trim()) ? pad(g.rowTitles, n, "") : undefined;
  const oneValuePerCell = sets.every((s) => s.subs.length <= 1);

  if (g.kind === "column" || g.kind === "multiplevariables" || g.kind === "nested" || ((g.kind === "grouped" || g.kind === "contingency" || g.kind === "partsofwhole") && oneValuePerCell)) {
    // One column per Prism column. Grouped, contingency and parts-of-whole tables with one value per cell keep their row titles (good for heat maps).
    if (g.kind === "nested") note("nested subcolumns were pooled into one column per group.");
    for (const s of sets) {
      const id = uid("c");
      const values: Cell[] = [];
      s.subs.forEach((sub) =>
        sub.values.forEach((v, r) => {
          if (g.kind === "column" || g.kind === "nested" || g.kind === "multiplevariables") {
            if (v === null) return;
            if (sub.excluded[r]) excluded.push({ key: columnKey(id, values.length), reason: "Excluded in Prism", at });
            values.push(v);
          } else {
            if (sub.excluded[r]) excluded.push({ key: columnKey(id, r), reason: "Excluded in Prism", at });
            values[r] = v;
          }
        }),
      );
      columns.push({ id, name: s.title || `Group ${String.fromCharCode(65 + columns.length)}`, values: g.kind === "column" || g.kind === "nested" || g.kind === "multiplevariables" ? values : pad(Array.from(values, (v) => v ?? null), titles ? n : values.length, null) });
    }
    return [{ id: uid("t"), kind: "column", name: g.title, columns, ...(titles && g.kind !== "column" ? { rowNames: titles } : {}), ...(excluded.length ? { excluded } : {}) }];
  }

  // Grouped table with replicates: one column per (row, data set), named "Row: Data set".
  note("Graphling has no grouped tables yet, so each row and data set became its own column.");
  for (let r = 0; r < n; r++) {
    for (const s of sets) {
      const id = uid("c");
      const values: Cell[] = [];
      s.subs.forEach((sub) => {
        const v = sub.values[r] ?? null;
        if (v === null) return;
        if (sub.excluded[r]) excluded.push({ key: columnKey(id, values.length), reason: "Excluded in Prism", at });
        values.push(v);
      });
      if (!values.length) continue;
      const rowName = titles?.[r]?.trim() || `Row ${r + 1}`;
      columns.push({ id, name: sets.length > 1 ? `${rowName}: ${s.title}` : rowName, values });
    }
  }
  return [{ id: uid("t"), kind: "column", name: g.title, columns, ...(excluded.length ? { excluded } : {}) }];
}

/** Reads one Prism cell. Prism marks excluded values with an attribute or a trailing asterisk. */
function readCell(raw: string, excludedAttr: boolean): { v: Cell; ex: boolean } {
  let s = raw.trim();
  let ex = excludedAttr;
  if (s.endsWith("*")) {
    s = s.slice(0, -1).trim();
    ex = true;
  }
  const v = toNumber(s);
  return { v, ex: ex && v !== null };
}

/** Merges notes that say the same thing about several tables: "“A” and “B”: …". */
function mergeNotes(warnings: string[]): string[] {
  const groups = new Map<string, string[]>();
  const out: string[] = [];
  for (const w of warnings) {
    const m = /^(“[^”]*”): (.*)$/s.exec(w);
    if (!m) {
      out.push(w);
      continue;
    }
    if (!groups.has(m[2])) groups.set(m[2], []);
    groups.get(m[2])!.push(m[1]);
  }
  for (const [msg, names] of groups) {
    const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    out.push(`${who}: ${names.length > 1 ? msg.replace(/^its /, "their ").replace(/^holds /, "hold ") : msg}`);
  }
  return out;
}

// ------------------------------------------------------------------ .pzfx

const PZFX_SUMMARY: Record<string, string> = { sdn: "mean, SD and N", sen: "mean, SEM and N", cvn: "mean, %CV and N", sd: "mean and SD", se: "mean and SEM", cv: "mean and %CV", upperlower: "mean with upper/lower limits", "low-high": "mean with low/high limits" };

export function importPzfx(text: string): PrismImport {
  const warnings: string[] = [];
  const root = parseXml(text);
  const file = walk(root, "GraphPadPrismFile")[0];
  if (!file) throw new Error("This is not a Prism .pzfx file.");
  const tableNodes = [...walk(file, "Table"), ...walk(file, "HugeTable")];
  const tables: DataTable[] = [];
  tableNodes.forEach((t, ti) => {
    const title = allText(kid(t, "Title")).trim() || `Table ${ti + 1}`;
    const readSub = (sc: XmlNode) => {
      const cells = kids(sc, "d").map((d) => readCell(allText(d), d.attrs.Excluded === "1" || d.attrs.Excluded?.toLowerCase() === "true"));
      return { values: cells.map((c) => c.v), excluded: cells.map((c) => c.ex) };
    };
    const xCol = kid(t, "XColumn") ?? kid(t, "XAdvancedColumn");
    const xFormat = (t.attrs.XFormat ?? "none").toLowerCase();
    const yFormat = (t.attrs.YFormat ?? "replicates").toLowerCase();
    const rowTitles = kid(kid(t, "RowTitlesColumn"), "Subcolumn");
    const g: Grid = {
      title,
      kind: normKind(t.attrs.TableType, !!xCol && xFormat !== "none"),
      replicates: yFormat === "replicates" || yFormat === "",
      formatName: PZFX_SUMMARY[yFormat] ?? yFormat,
      rowTitles: rowTitles ? kids(rowTitles, "d").map((d) => allText(d).trim()) : undefined,
      sets: [...kids(t, "YColumn"), ...kids(t, "YAdvancedColumn")].map((y) => ({ title: allText(kid(y, "Title")).trim(), subs: kids(y, "Subcolumn").map(readSub) })),
    };
    if (xCol) {
      const sc = kids(xCol, "Subcolumn")[0];
      g.x = sc ? readSub(sc).values : [];
      g.xTitle = allText(kid(xCol, "Title")).trim();
      if (xFormat === "date" || xFormat === "time" || xFormat === "elapsed") warnings.push(`“${title}”: X values are dates or times; only plain numbers were read.`);
    }
    if (!g.sets.length) {
      warnings.push(`“${title}”: no data columns, skipped.`);
      return;
    }
    tables.push(...gridToTables(g, warnings));
  });
  if (!tables.length && !warnings.length) warnings.push("The file holds no data tables.");
  return { tables, warnings: mergeNotes(warnings) };
}

// ------------------------------------------------------------------ .prism (Prism 10)

const MAX_UNZIPPED = 200 * 1024 * 1024;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const titleOf = (v: unknown): string | undefined => (typeof v === "string" ? v : isObj(v) && typeof v.string === "string" ? v.string : undefined);
const SAFE_UID = /^[A-Za-z0-9_.-]{1,128}$/;

export function importPrism(bytes: Uint8Array): PrismImport {
  const warnings: string[] = [];
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        // Only the JSON and CSV parts are needed; refuse anything implausibly large.
        if (!/\.(json|csv)$/i.test(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_UNZIPPED) throw new Error("The .prism file is too large to open.");
        return true;
      },
    });
  } catch (e) {
    throw new Error(e instanceof Error && /too large/.test(e.message) ? e.message : "This is not a readable Prism .prism file.");
  }
  const json = (path: string): Json | undefined => {
    const f = files[path];
    if (!f) return undefined;
    try {
      const v = JSON.parse(strFromU8(f));
      return isObj(v) ? v : undefined;
    } catch {
      return undefined;
    }
  };
  if (!files["document.json"]) throw new Error("This is not a Prism .prism file (document.json is missing).");
  const doc = json("document.json") ?? {};

  // Data sheets in document order when listed, otherwise in archive order.
  let sheetUids: string[] = [];
  const sheets = doc.sheets;
  if (isObj(sheets) && Array.isArray(sheets.data)) sheetUids = sheets.data.filter((s): s is string => typeof s === "string");
  else if (Array.isArray(sheets)) sheetUids = sheets.map((s) => (isObj(s) ? (s.uid ?? s.id) : s)).filter((s): s is string => typeof s === "string");
  if (!sheetUids.length) sheetUids = Object.keys(files).map((p) => /^data\/sheets\/([^/]+)\/sheet\.json$/.exec(p)?.[1]).filter((s): s is string => !!s);

  const tables: DataTable[] = [];
  // Which Graphling table (and which group or data set in it) each Prism data set became.
  const fromSet = new Map<string, { table: DataTable; index: number }>();
  for (const sid of sheetUids) {
    if (!SAFE_UID.test(sid)) continue;
    const sheet = json(`data/sheets/${sid}/sheet.json`);
    const table = sheet && isObj(sheet.table) ? sheet.table : undefined;
    if (!sheet || !table || typeof table.uid !== "string" || !SAFE_UID.test(table.uid)) continue;
    const format = String(table.format ?? "").toLowerCase();
    if (format === "view") continue;
    const title = titleOf(sheet.title) ?? titleOf(sheet.name) ?? `Table ${tables.length + 1}`;
    const csv = files[`data/tables/${table.uid}/data.csv`];
    if (!csv) {
      warnings.push(`“${title}”: its data were missing from the file, skipped.`);
      continue;
    }
    const rows = parseDelimited(strFromU8(csv), true);
    const col = (c: number) => rows.map((r) => r[c] ?? "");
    const setJson = (u: unknown) => (typeof u === "string" && SAFE_UID.test(u) ? json(`data/sets/${u}.json`) : undefined);
    const subCount = (ds: Json | undefined, fallback: number) => (ds && Array.isArray(ds.replicates) && ds.replicates.length ? ds.replicates.length : fallback);
    const dataFormat = String(table.dataFormat ?? "replicates").toLowerCase();
    const reps = typeof table.replicatesCount === "number" && table.replicatesCount > 0 ? table.replicatesCount : 1;
    const summary = /sd|se|sem|cv|high|low|upper|lower|plus|ci/.test(dataFormat) && !/replicate/.test(dataFormat);
    // Summary formats store mean plus error (and maybe N) side by side.
    const perSet = summary ? (/_n$|n$/.test(dataFormat) ? 3 : 2) : reps;

    let c = 0;
    const g: Grid = { title, kind: normKind(format, !!table.xDataSet), replicates: !summary, formatName: dataFormat.replace(/_/g, " "), sets: [] };
    if (table.rowTitlesDataSet) g.rowTitles = col(c++);
    if (table.xDataSet) {
      const xs = setJson(table.xDataSet);
      g.xTitle = titleOf(xs?.title);
      g.x = col(c).map((s) => toNumber(s));
      c += Math.max(1, subCount(xs, 1));
    }
    for (const u of Array.isArray(table.dataSets) ? table.dataSets : []) {
      const ds = setJson(u);
      const k = summary ? perSet : subCount(ds, reps);
      const subs = Array.from({ length: k }, (_, j) => {
        const cells = col(c + j).map((s) => readCell(s, false));
        return { values: cells.map((x) => x.v), excluded: cells.map((x) => x.ex) };
      });
      c += k;
      g.sets.push({ title: titleOf(ds?.title) ?? `Data set ${g.sets.length + 1}`, subs });
    }
    if (!g.sets.length) {
      warnings.push(`“${title}”: no data columns, skipped.`);
      continue;
    }
    const made = gridToTables(g, warnings);
    tables.push(...made);
    const setUids = (Array.isArray(table.dataSets) ? table.dataSets : []).filter((u): u is string => typeof u === "string");
    // Data sets map to groups one to one in column and XY tables; otherwise to the whole table.
    const t0 = made[0];
    if (t0) setUids.forEach((u, i) => fromSet.set(u, { table: t0, index: (t0.kind === "xy" ? t0.datasets.length : t0.columns.length) === setUids.length ? i : -1 }));
  }
  if (!tables.length) warnings.push("No data tables could be read from this .prism file. Saving it from Prism as .pzfx and opening that usually works.");

  const listed = (key: string, dir: string) => {
    const l = isObj(sheets) && Array.isArray(sheets[key]) ? (sheets[key] as unknown[]).filter((x): x is string => typeof x === "string") : [];
    return l.length ? l : [...new Set(Object.keys(files).map((p) => new RegExp(`^${dir}/([^/]+)/sheet\\.json$`).exec(p)?.[1]).filter((x): x is string => !!x))];
  };

  // Graphs: title and data from the readable sheet; formatting is in an undocumented binary file and is not read.
  const graphs: GraphSpec[] = [];
  const graphNotes: string[] = [];
  for (const gid of listed("graphs", "graphs")) {
    if (!SAFE_UID.test(gid)) continue;
    const gs = json(`graphs/${gid}/sheet.json`);
    if (!gs) continue;
    const title = titleOf(gs.title) ?? `Graph ${graphs.length + 1}`;
    const inputs = Array.isArray(gs.inputDataSets) ? gs.inputDataSets.filter((u): u is string => typeof u === "string") : [];
    const target = inputs.map((u) => fromSet.get(u)).find(Boolean);
    if (!target) {
      graphNotes.push(`graph “${title}” was skipped because its data table is not in the file`);
      continue;
    }
    const t = target.table;
    const kind = t.kind === "xy" ? "xy" : t.columns.every((c) => c.values.filter((v) => v !== null).length <= 1) ? "bar" : "scatter";
    graphs.push(newGraph(t.id, kind, title));
  }
  if (graphs.length)
    warnings.push(`${graphs.length} graph${graphs.length === 1 ? "" : "s"} recreated with Prism's titles and data in Graphling's default style. Prism keeps graph formatting (graph type, colours, axis ranges, text boxes) in an undocumented binary format, so it is not imported.`);
  if (graphNotes.length) warnings.push(graphNotes.join("; ") + ".");

  // Analyses: Prism stores their settings as readable JSON.
  const analyses: Analysis[] = [];
  for (const aid of listed("analyses", "analyses")) {
    if (!SAFE_UID.test(aid)) continue;
    const as = json(`analyses/${aid}/sheet.json`);
    if (!as) continue;
    const title = titleOf(as.title) ?? "Analysis";
    const params = json(`analyses/${aid}/parameters.json`);
    const content = params && isObj(params.content) ? params.content : {};
    const design = String(content.experimentalDesign ?? "");
    const inputs = [...(Array.isArray(as.inputDataSets) ? as.inputDataSets : [])].filter((u): u is string => typeof u === "string");
    const targets = inputs.map((u) => fromSet.get(u)).filter((x): x is { table: DataTable; index: number } => !!x);
    if (!targets.length) {
      warnings.push(`Analysis “${title}” was not imported: in Prism its data table had been deleted ("orphaned"), so there is nothing to re-run.`);
      continue;
    }
    const t = targets[0].table;
    const cls = String(as.analysisClass ?? params?.analysisClass ?? "");
    if (cls === "T_TESTS_AND_NONPARAMETRIC" && t.kind === "column" && t.columns.length >= 2) {
      const idx = targets.filter((x) => x.table === t && x.index >= 0).map((x) => x.index);
      const [ia, ib] = idx.length >= 2 ? idx : [0, 1];
      const opts: Analysis["options"] = { columnA: t.columns[ia].id, columnB: t.columns[ib].id };
      if (/MANN|WHITNEY/i.test(design)) analyses.push(newAnalysis(t.id, "mannwhitney", title, opts));
      else {
        opts.paired = /(^|_)PAIRED/.test(design) && !/UNPAIRED/.test(design);
        opts.welch = /WELCH/.test(design);
        analyses.push(newAnalysis(t.id, "ttest", title, opts));
      }
    } else warnings.push(`Analysis “${title}” (${cls.replace(/_/g, " ").toLowerCase() || "unknown type"}) is not one Graphling can import yet.`);
  }

  return { tables, graphs, analyses, warnings: mergeNotes(warnings) };
}
