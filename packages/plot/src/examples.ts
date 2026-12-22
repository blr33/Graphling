// Full example datasets, kept apart from the presets so a new graph starts clean.
// All values are synthetic, generated here with a fixed random seed. They are shaped
// like plots common in chemical biology papers (target engagement against a vehicle
// control, degradation and viability dose-response curves, standard curves), and the
// layouts follow conventions seen in recent papers: mean ± s.d., every replicate
// shown as a point, and multiplicity-adjusted P values as asterisks.

import type { Analysis, ColumnTable, GraphSpec, GroupedTable, XYTable } from "./model";
import { DEFAULT_STYLE, type StyleName } from "./style";
import { fitGroupedWidth } from "./grouped";
import { newAnalysis, newGraph, uid } from "./templates";

export interface ExampleBundle {
  tables: (ColumnTable | XYTable | GroupedTable)[];
  analyses: Analysis[];
  graphs: GraphSpec[];
}

export interface Example {
  id: string;
  title: string;
  description: string;
  build: (style: StyleName) => ExampleBundle;
}

/** Small deterministic random generator so examples are the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  const uniform = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return {
    normal: (mean: number, sd: number) => {
      const u = Math.max(1e-12, uniform());
      const v = uniform();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
  };
}

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

function column(name: string, groups: [string, number, number][], n: number, seed: number, digits = 1): ColumnTable {
  const r = rng(seed);
  return {
    id: uid("t"),
    kind: "column",
    name,
    columns: groups.map(([g, mean, sd]) => ({ id: uid("c"), name: g, values: Array.from({ length: n }, () => round(r.normal(mean, sd), digits)) })),
  };
}

function doseResponse(name: string, xTitle: string, sets: [string, number, number, number, number][], x: number[], reps: number, noise: number, seed: number): XYTable {
  const r = rng(seed);
  const f = (v: number, bottom: number, top: number, logec: number, hill: number) => bottom + (top - bottom) / (1 + 10 ** ((logec - v) * hill));
  return {
    id: uid("t"),
    kind: "xy",
    name,
    xTitle,
    x,
    replicates: reps,
    datasets: sets.map(([n, b, t, l, h]) => ({
      id: uid("d"),
      name: n,
      values: Array.from({ length: reps }, () => x.map((v) => round(r.normal(f(v, b, t, l, h), noise)))),
    })),
  };
}

export const EXAMPLES: Example[] = [
  {
    id: "engagement",
    title: "Target engagement against a vehicle control",
    description: "Four treatments and a vehicle, four biological replicates each. Dot plot, mean ± s.d., Dunnett's test against vehicle, line after the control.",
    build: (style) => {
      const t = column(
        "Target engagement",
        [["Vehicle", 100, 7], ["0.1 µM", 88, 8], ["1 µM", 54, 7], ["10 µM", 21, 5], ["Inactive analog", 97, 8]],
        4,
        11,
      );
      t.controlId = t.columns[0].id;
      const a = newAnalysis(t.id, "anova", "Engagement: ANOVA with Dunnett", { posthoc: "Dunnett" });
      const g = newGraph(t.id, "scatter", "Target engagement", "Probe labeling (% of vehicle)", style);
      g.analysisId = a.id;
      g.controlSeparator = true;
      g.panelLabel = "a";
      return { tables: [t], analyses: [a], graphs: [g] };
    },
  },
  {
    id: "degradation",
    title: "Degrader dose-response (DC50)",
    description: "Protein remaining after 24 h across 11 concentrations, triplicates, two degraders. Four-parameter fits with DC50.",
    build: (style) => {
      const x = Array.from({ length: 11 }, (_, i) => round(-10 + i * 0.5, 1));
      const t = doseResponse("Degradation", "log[degrader] (M)", [["Degrader 1", 8, 100, -8.1, -1.2], ["Degrader 2", 35, 100, -7.0, -1.0]], x, 3, 4, 23);
      const a = newAnalysis(t.id, "fourpl", "Degradation: dose-response fit");
      const g = newGraph(t.id, "xy", "Degradation", "Protein remaining (% of DMSO)", style);
      g.analysisId = a.id;
      g.errorBars = "SD";
      g.panelLabel = "b";
      return { tables: [t], analyses: [a], graphs: [g] };
    },
  },
  {
    id: "viability",
    title: "Cell viability (IC50)",
    description: "Viability of one cell line treated with three inhibitors, triplicates. Four-parameter fits with IC50.",
    build: (style) => {
      const x = Array.from({ length: 9 }, (_, i) => -9 + i * 0.5);
      const t = doseResponse(
        "Viability",
        "log[inhibitor] (M)",
        [["Inhibitor A", 3, 100, -7.6, -1.4], ["Inhibitor B", 10, 100, -6.6, -1.1], ["Inhibitor C", 40, 100, -5.8, -1.0]],
        x,
        3,
        5,
        37,
      );
      const a = newAnalysis(t.id, "fourpl", "Viability: dose-response fit");
      const g = newGraph(t.id, "xy", "Viability", "Viability (% of control)", style);
      g.analysisId = a.id;
      g.panelLabel = "c";
      return { tables: [t], analyses: [a], graphs: [g] };
    },
  },
  {
    id: "two-groups",
    title: "Two conditions, bar graph with points",
    description: "Knockdown versus control, six replicates each. Bars with every point shown, mean ± s.d., unpaired t test.",
    build: (style) => {
      const t = column("Knockdown", [["Control siRNA", 1.0, 0.12], ["Target siRNA", 0.38, 0.08]], 6, 41, 2);
      const a = newAnalysis(t.id, "ttest", "Knockdown: unpaired t test", { columnA: t.columns[0].id, columnB: t.columns[1].id });
      const g = newGraph(t.id, "bar", "Knockdown", "Relative mRNA level", style);
      g.analysisId = a.id;
      g.showPoints = true;
      g.barWidth = 0.6;
      g.panelLabel = "d";
      return { tables: [t], analyses: [a], graphs: [g] };
    },
  },
  {
    id: "distribution",
    title: "Distributions across cell lines",
    description: "Twelve measurements in each of four cell lines. Box and whiskers (min to max), Tukey's test between every pair.",
    build: (style) => {
      const t = column("Cell lines", [["Line 1", 12, 2.5], ["Line 2", 15, 3], ["Line 3", 9, 2], ["Line 4", 21, 3.5]], 12, 53);
      const a = newAnalysis(t.id, "anova", "Cell lines: ANOVA with Tukey", { posthoc: "Tukey" });
      const g = newGraph(t.id, "box", "Cell lines", "Signal (a.u.)", style);
      g.analysisId = a.id;
      g.showPoints = true;
      g.showBrackets = false;
      g.panelLabel = "e";
      return { tables: [t], analyses: [a], graphs: [g] };
    },
  },
  {
    id: "standard-curve",
    title: "Protein standard curve",
    description: "Absorbance of eight standards in duplicate, fitted with linear regression.",
    build: (style) => {
      const r = rng(67);
      const x = [0, 25, 125, 250, 500, 750, 1000, 1500];
      const t: XYTable = {
        id: uid("t"),
        kind: "xy",
        name: "Standard curve",
        xTitle: "Protein (µg/ml)",
        x,
        replicates: 2,
        datasets: [{ id: uid("d"), name: "Standards", values: [0, 1].map(() => x.map((v) => round(0.09 + 0.00078 * v + r.normal(0, 0.015), 3))) }],
      };
      const a = newAnalysis(t.id, "linear", "Standard curve: linear regression");
      const g = newGraph(t.id, "xy", "Standard curve", "Absorbance (562 nm)", style);
      g.analysisId = a.id;
      g.panelLabel = "f";
      return { tables: [t], analyses: [a], graphs: [g] };
    },
  },
  {
    id: "heatmap-counts",
    title: "Cell populations by treatment (heat map)",
    description: "Cell counts for six populations under four treatments. Each cell shows the count and, beneath it, its percent of the column.",
    build: (style) => {
      const r = rng(83);
      const pops: [string, number][] = [["T cells", 4200], ["B cells", 2100], ["NK cells", 640], ["Monocytes", 1500], ["Neutrophils", 3100], ["Dendritic cells", 210]];
      const effect = [1, 0.7, 1.4, 1.1];
      const t: ColumnTable = {
        id: uid("t"),
        kind: "column",
        name: "Cell populations",
        rowNames: pops.map((p) => p[0]),
        columns: ["Vehicle", "Drug A", "Drug B", "Drug C"].map((name, c) => ({
          id: uid("c"),
          name,
          values: pops.map(([, base], i) => Math.round(base * (i % 2 ? effect[c] : 1 / effect[c]) * (1 + r.normal(0, 0.08)))),
        })),
      };
      t.controlId = t.columns[0].id;
      const g = newGraph(t.id, "heatmap", "Cell populations", "", style);
      g.heatmap = { ...g.heatmap!, second: "pctCol", decimals: 0 };
      g.palette = "Yellow-green-blue";
      g.panelLabel = "g";
      return { tables: [t], analyses: [], graphs: [g] };
    },
  },
  {
    id: "grouped-genotype",
    title: "Response by genotype and treatment (grouped)",
    description: "Three genotypes side by side under each of three treatments, five replicates each. Every value is a point, mean ± s.d., and a legend names the genotypes.",
    build: (style) => {
      const r = rng(97);
      const sets: [string, number[]][] = [["Wild type", [1, 3.2, 4.6]], ["Heterozygote", [1.05, 2.3, 3.1]], ["Knockout", [0.95, 1.2, 1.5]]];
      const t: GroupedTable = {
        id: uid("t"),
        kind: "grouped",
        name: "Response by genotype",
        rowNames: ["Vehicle", "Drug A", "Drug B"],
        replicates: 5,
        datasets: sets.map(([name, means]) => ({ id: uid("d"), name, values: Array.from({ length: 5 }, () => means.map((m) => round(r.normal(m, 0.1 + m * 0.08), 2))) })),
      };
      const g = fitGroupedWidth(newGraph(t.id, "groupedDot", "Response by genotype", "Fold induction", style), t);
      g.panelLabel = "h";
      return { tables: [t], analyses: [], graphs: [g] };
    },
  },
];

export function buildExample(id: string, style: StyleName = DEFAULT_STYLE): ExampleBundle {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) throw new Error(`Unknown example: ${id}`);
  return ex.build(style);
}
