// Turns an imported file plus a recipe into a data table, a graph and (when it makes
// sense) a test against the control. Re-running it with an edited recipe rebuilds
// the same table in place, so the original file is never touched.
import {
  applyRecipe,
  newAnalysis,
  newGraph,
  type Analysis,
  type DataTable,
  type GraphSpec,
  type ImportRecipe,
  type Project,
  type SourceFile,
} from "@graphling/plot";

/** Graph settings that follow from the recipe: type, titles, control line and colour. */
export function graphFromRecipe(g: GraphSpec, t: DataTable, r: ImportRecipe): GraphSpec {
  const series = { ...g.series };
  const controlId = t.kind === "column" ? t.controlId : undefined;
  if (controlId && r.controlColor) series[controlId] = { ...series[controlId], color: r.controlColor };
  return {
    ...g,
    kind: t.kind === "xy" ? "xy" : r.graphKind === "xy" ? "scatter" : r.graphKind,
    showPoints: true,
    controlSeparator: !!controlId,
    yAxis: { ...g.yAxis, title: r.yTitle ?? g.yAxis.title },
    xAxis: { ...g.xAxis, title: r.xTitle ?? g.xAxis.title },
    series,
  };
}

/** The test the recipe asks for: Dunnett against the control, a t test for two groups, or Tukey. */
function autoAnalysis(t: DataTable, r: ImportRecipe): Analysis | undefined {
  if (r.stats !== "auto" || t.kind !== "column") return undefined;
  const cols = t.columns.filter((c) => c.values.filter((v) => v !== null).length >= 2);
  if (cols.length < 2) return undefined;
  if (t.columns.length === 2) return newAnalysis(t.id, "ttest", `${t.name}: t test`, { columnA: t.columns[0].id, columnB: t.columns[1].id });
  return t.controlId
    ? newAnalysis(t.id, "anova", `${t.name}: ANOVA with Dunnett`, { posthoc: "Dunnett" })
    : newAnalysis(t.id, "anova", `${t.name}: ANOVA with Tukey`, { posthoc: "Tukey" });
}

const versionName = (p: Project, src: SourceFile) => {
  const base = src.name.replace(/\.[^.]+$/, "");
  const n = p.tables.filter((t) => t.import?.sourceId === src.id).length;
  return n ? `${base} (version ${n + 1})` : base;
};

/** Adds a new version (table, graph, analysis) built from the file by the recipe. */
export function addVersion(p: Project, src: SourceFile, r: ImportRecipe, tableId: string, style?: string): { project: Project; graphId: string; tableId: string } {
  const name = versionName(p, src);
  const { table } = applyRecipe(src, r, tableId, name);
  let g = newGraph(table.id, table.kind === "xy" ? "xy" : r.graphKind === "xy" ? "scatter" : r.graphKind, name, r.yTitle ?? "", (style as never) ?? undefined);
  g = graphFromRecipe(g, table, r);
  const a = autoAnalysis(table, r);
  if (a) g.analysisId = a.id;
  const sources = (p.sources ?? []).some((s) => s.id === src.id) ? p.sources! : [...(p.sources ?? []), src];
  return {
    project: { ...p, sources, tables: [...p.tables, table], graphs: [...p.graphs, g], analyses: a ? [...p.analyses, a] : p.analyses },
    graphId: g.id,
    tableId: table.id,
  };
}

/** Rebuilds an existing version from its file with an edited recipe, updating its graphs. */
export function updateVersion(p: Project, tableId: string, r: ImportRecipe): Project {
  const old = p.tables.find((t) => t.id === tableId);
  const src = p.sources?.find((s) => s.id === old?.import?.sourceId);
  if (!old || !src) return p;
  const { table } = applyRecipe(src, r, tableId, old.name);
  return {
    ...p,
    tables: p.tables.map((t) => (t.id === tableId ? table : t)),
    graphs: p.graphs.map((g) => (g.tableId === tableId ? graphFromRecipe(g, table, r) : g)),
  };
}
