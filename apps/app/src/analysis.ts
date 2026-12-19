import type { Analysis, AnalysisType, Bracket, DataTable, FitCurve, XYTable } from "@graphling/plot";
import {
  describe,
  formatP,
  fourParamLogistic,
  linearRegression,
  mannWhitney,
  nonlinearFit,
  oneWayAnova,
  pairedTTest,
  pairs,
  stars,
  unpairedTTest,
} from "@graphling/stats";

export interface ResultRow {
  label: string;
  value: string;
  /** Rows marked as headings start a new block in the results table. */
  heading?: boolean;
}

export interface AnalysisOutput {
  title: string;
  /** One plain-English sentence describing the main result. */
  summary: string;
  /** What the test assumes, in plain words. */
  assumptions: string[];
  rows: ResultRow[];
  brackets: Bracket[];
  fits: FitCurve[];
  error?: string;
}

export interface AnalysisChoice {
  type: AnalysisType;
  label: string;
  description: string;
}

export const COLUMN_ANALYSES: AnalysisChoice[] = [
  { type: "descriptive", label: "Descriptive statistics", description: "Mean, SD, SEM, median, quartiles and the 95% confidence interval of each column." },
  { type: "ttest", label: "t test (two groups)", description: "Compares the means of two groups. Choose unpaired, Welch's, or paired." },
  { type: "mannwhitney", label: "Mann-Whitney test", description: "Compares two groups without assuming normal distributions, using ranks." },
  { type: "anova", label: "One-way ANOVA", description: "Compares the means of three or more groups, then tests which pairs differ." },
];

export const XY_ANALYSES: AnalysisChoice[] = [
  { type: "linear", label: "Linear regression", description: "Fits a straight line and reports the slope, intercept and R²." },
  { type: "fourpl", label: "Dose-response curve (four parameters)", description: "Fits a sigmoidal curve to log(concentration) data and reports the EC50." },
];

const fmt = (v: number, digits = 4) => {
  if (!Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e6)) return v.toExponential(3);
  return Number(v.toPrecision(digits + 1)).toString();
};

const pLine = (p: number) => `${formatP(p)} (${stars(p)})`;

export function runAnalysis(a: Analysis, table: DataTable | undefined): AnalysisOutput {
  const base: AnalysisOutput = { title: a.name, summary: "", assumptions: [], rows: [], brackets: [], fits: [] };
  if (!table) return { ...base, error: "The data table for this analysis was deleted." };
  try {
    if (table.kind === "column") return runColumn(a, table, base);
    return runXY(a, table, base);
  } catch (e) {
    return { ...base, error: e instanceof Error ? e.message : String(e) };
  }
}

function runColumn(a: Analysis, table: Extract<DataTable, { kind: "column" }>, out: AnalysisOutput): AnalysisOutput {
  const cols = table.columns;
  const pick = (id: string | undefined, fallback: number) => cols.find((c) => c.id === id) ?? cols[fallback];
  switch (a.type) {
    case "descriptive": {
      out.summary = `Summary statistics for ${cols.length} column${cols.length === 1 ? "" : "s"}.`;
      for (const c of cols) {
        const d = describe(c.values);
        out.rows.push(
          { label: c.name, value: "", heading: true },
          { label: "Number of values", value: String(d.n) },
          { label: "Mean", value: fmt(d.mean) },
          { label: "Std. deviation (SD)", value: fmt(d.sd) },
          { label: "Std. error of mean (SEM)", value: fmt(d.sem) },
          { label: "Median", value: fmt(d.median) },
          { label: "25% and 75% percentiles", value: `${fmt(d.q1)} to ${fmt(d.q3)}` },
          { label: "Minimum to maximum", value: `${fmt(d.min)} to ${fmt(d.max)}` },
          { label: "95% CI of mean", value: `${fmt(d.ciLow)} to ${fmt(d.ciHigh)}` },
        );
      }
      return out;
    }
    case "ttest": {
      const A = pick(a.options.columnA, 0);
      const B = pick(a.options.columnB, 1);
      if (!A || !B) throw new Error("A t test needs two columns.");
      const r = a.options.paired ? pairedTTest(A.values, B.values) : unpairedTTest(A.values, B.values, !!a.options.welch);
      const sig = r.p < 0.05;
      out.summary = `${B.name} ${sig ? "differs from" : "does not differ significantly from"} ${A.name} (P = ${formatP(r.p)}); the ${a.options.paired ? "mean of the paired differences" : "difference between means"} is ${fmt(r.meanDiff)}.`;
      out.assumptions = a.options.paired
        ? ["Each pair of values comes from the same subject or matched set.", "The differences between pairs follow roughly a normal distribution."]
        : [
            "The two groups are independent of each other.",
            "Values in each group follow roughly a normal distribution.",
            a.options.welch ? "Welch's test does not assume the two groups have equal standard deviations." : "Both groups have similar standard deviations. If not, choose Welch's test.",
          ];
      out.rows.push(
        { label: "Test", value: r.test },
        { label: "Columns compared", value: `${A.name} vs. ${B.name}` },
        { label: "P value", value: pLine(r.p) },
        { label: "t, df", value: `t = ${fmt(r.t)}, df = ${fmt(r.df)}` },
        { label: `Difference (${B.name} − ${A.name})`, value: fmt(r.meanDiff) },
        { label: "95% CI of difference", value: `${fmt(r.ciLow)} to ${fmt(r.ciHigh)}` },
        { label: "R squared (effect size)", value: fmt(r.rSquared) },
      );
      out.brackets = [{ a: cols.indexOf(A), b: cols.indexOf(B), label: stars(r.p) }];
      return out;
    }
    case "mannwhitney": {
      const A = pick(a.options.columnA, 0);
      const B = pick(a.options.columnB, 1);
      if (!A || !B) throw new Error("The Mann-Whitney test needs two columns.");
      const r = mannWhitney(A.values, B.values);
      out.summary = `The distributions of ${A.name} and ${B.name} ${r.p < 0.05 ? "differ" : "do not differ significantly"} (P = ${formatP(r.p)}).`;
      out.assumptions = ["The two groups are independent of each other.", "The test compares ranks, so it does not assume normal distributions.", "It asks whether values in one group tend to be larger, not specifically whether the medians differ."];
      out.rows.push(
        { label: "Test", value: "Mann-Whitney test" },
        { label: "P value", value: pLine(r.p) },
        { label: "Exact or approximate P value", value: r.method === "exact" ? "Exact" : "Normal approximation (ties or large samples)" },
        { label: "Mann-Whitney U", value: fmt(r.u) },
        { label: `Median of ${A.name}`, value: fmt(r.medianA) },
        { label: `Median of ${B.name}`, value: fmt(r.medianB) },
      );
      out.brackets = [{ a: cols.indexOf(A), b: cols.indexOf(B), label: stars(r.p) }];
      return out;
    }
    case "anova": {
      const posthoc = a.options.posthoc ?? "Tukey";
      const control = Math.max(0, cols.findIndex((c) => c.id === table.controlId));
      const r = oneWayAnova(cols.map((c) => c.values), { posthoc, control });
      out.summary = `The group means ${r.p < 0.05 ? "differ" : "do not differ significantly"} overall (P = ${formatP(r.p)}).${
        posthoc === "Dunnett" ? ` Each group was compared with ${cols[control]?.name ?? "the control"}.` : posthoc === "Tukey" ? " Every pair of groups was compared." : ""
      }`;
      out.assumptions = [
        "The groups are independent of each other.",
        "Values in each group follow roughly a normal distribution.",
        "All groups have similar standard deviations.",
        ...(posthoc === "Dunnett" && !table.controlId ? ["No control is marked, so the first column is used as the control. Mark one in the data table."] : []),
      ];
      out.rows.push(
        { label: "Test", value: "Ordinary one-way ANOVA" },
        { label: "P value", value: pLine(r.p) },
        { label: "F (DFn, DFd)", value: `F (${r.dfBetween}, ${r.dfWithin}) = ${fmt(r.f)}` },
        { label: "R squared", value: fmt(r.rSquared) },
        { label: "Sum of squares between / within", value: `${fmt(r.ssBetween)} / ${fmt(r.ssWithin)}` },
      );
      if (r.comparisons.length) {
        out.rows.push({ label: `${posthoc}'s multiple comparisons`, value: "", heading: true });
        for (const c of r.comparisons) {
          out.rows.push({ label: `${cols[c.a].name} vs. ${cols[c.b].name}`, value: `diff ${fmt(c.meanDiff)}, adjusted P ${formatP(c.p)} (${c.summary})` });
          out.brackets.push({ a: c.a, b: c.b, label: c.summary });
        }
      }
      return out;
    }
    default:
      throw new Error("This analysis needs an XY table.");
  }
}

function runXY(a: Analysis, table: XYTable, out: AnalysisOutput): AnalysisOutput {
  if (a.type !== "linear" && a.type !== "fourpl") throw new Error("This analysis needs a column table.");
  const parts: string[] = [];
  table.datasets.forEach((ds, di) => {
    const pts = pairs(table.x, ds.values);
    out.rows.push({ label: ds.name, value: "", heading: true });
    try {
      if (a.type === "linear") {
        const r = linearRegression(pts);
        out.rows.push(
          { label: "Slope", value: `${fmt(r.slope)} ± ${fmt(r.slopeSE)} (SE)` },
          { label: "Y intercept", value: `${fmt(r.intercept)} ± ${fmt(r.interceptSE)} (SE)` },
          { label: "X intercept", value: fmt(r.xIntercept) },
          { label: "95% CI of slope", value: `${fmt(r.slopeCI[0])} to ${fmt(r.slopeCI[1])}` },
          { label: "R squared", value: fmt(r.rSquared) },
          { label: "Is the slope non-zero? P value", value: pLine(r.p) },
          { label: "Sy.x", value: fmt(r.syx) },
          { label: "Number of points", value: String(r.n) },
        );
        out.fits.push({ datasetIndex: di, f: (x) => r.intercept + r.slope * x });
        parts.push(`${ds.name}: slope ${fmt(r.slope)} (P = ${formatP(r.p)})`);
      } else {
        const r = nonlinearFit(fourParamLogistic, pts);
        r.params.forEach((p, i) => out.rows.push({ label: p, value: `${fmt(r.values[i])} (95% CI ${fmt(r.ci[i][0])} to ${fmt(r.ci[i][1])})` }));
        out.rows.push(
          { label: "EC50", value: fmt(r.derived.EC50) },
          { label: "R squared", value: fmt(r.rSquared) },
          { label: "Sum of squares", value: fmt(r.ssr) },
          { label: "Degrees of freedom", value: String(r.df) },
          { label: "Converged", value: r.converged ? "Yes" : "No — check the data and starting values" },
        );
        const v = r.values;
        out.fits.push({ datasetIndex: di, f: (x) => fourParamLogistic.f(x, v) });
        parts.push(`${ds.name}: EC50 ${fmt(r.derived.EC50)} (LogEC50 ${fmt(v[2])})`);
      }
    } catch (e) {
      out.rows.push({ label: "Could not fit", value: e instanceof Error ? e.message : String(e) });
    }
  });
  out.summary = parts.join("; ") + ".";
  out.assumptions =
    a.type === "linear"
      ? ["The relationship between X and Y is a straight line.", "The scatter of points around the line follows a normal distribution with the same spread everywhere.", "X values are known exactly."]
      : ["X values are the logarithm (base 10) of concentration.", "The response follows a sigmoidal curve with a bottom and top plateau.", "Scatter around the curve follows a normal distribution with the same spread everywhere."];
  return out;
}
