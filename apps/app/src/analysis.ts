import { groupedCells, withoutExcluded, type Analysis, type AnalysisType, type Bracket, type DataTable, type FitCurve, type XYTable } from "@graphling/plot";
import {
  compareFits,
  curveModel,
  CURVE_MODELS,
  describe,
  fitCurve,
  fitGlobal,
  formatP,
  linearRegression,
  mannWhitney,
  type CurveFit,
  type CurveFitOptions,
  type CurveModel,
  type ParamResult,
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

/** Tests offered for grouped tables, where each combination of category and group is one group of values. */
export const GROUPED_ANALYSES: AnalysisChoice[] = COLUMN_ANALYSES.filter((c) => c.type !== "anova").map((c) => (c.type === "descriptive" ? { ...c, description: "Mean, SD, SEM, median, quartiles and the 95% confidence interval of each group in each category." } : c));

export const XY_ANALYSES: AnalysisChoice[] = [
  { type: "linear", label: "Linear regression", description: "Fits a straight line and reports the slope, intercept and R²." },
  { type: "fourpl", label: "Nonlinear regression (curve fit)", description: "Dose-response (EC50, IC50), enzyme kinetics, binding, exponential decay and growth. Profile-likelihood confidence intervals, global fits and model comparison." },
];

const fmt = (v: number, digits = 4) => {
  if (!Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e6)) return v.toExponential(3);
  return Number(v.toPrecision(digits + 1)).toString();
};

const pLine = (p: number) => `${formatP(p)} (${stars(p)})`;

export function runAnalysis(a: Analysis, table0: DataTable | undefined): AnalysisOutput {
  // Excluded values stay in the table but are left out of every analysis.
  const table = table0 && withoutExcluded(table0);
  const base: AnalysisOutput = { title: a.name, summary: "", assumptions: [], rows: [], brackets: [], fits: [] };
  if (!table) return { ...base, error: "The data table for this analysis was deleted." };
  try {
    if (table.kind === "grouped") {
      if (!GROUPED_ANALYSES.some((c) => c.type === a.type)) throw new Error("This analysis is not available for grouped tables.");
      return runColumn(a, groupedCells(table), base);
    }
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
      out.brackets = [{ a: cols.indexOf(A), b: cols.indexOf(B), label: stars(r.p), p: r.p }];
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
      out.brackets = [{ a: cols.indexOf(A), b: cols.indexOf(B), label: stars(r.p), p: r.p }];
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
          out.brackets.push({ a: c.a, b: c.b, label: c.summary, p: c.p });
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
  if (a.type === "fourpl") return runCurveFit(a, table, out);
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
      }
    } catch (e) {
      out.rows.push({ label: "Could not fit", value: e instanceof Error ? e.message : String(e) });
    }
  });
  out.summary = parts.join("; ") + ".";
  out.assumptions =
    ["The relationship between X and Y is a straight line.", "The scatter of points around the line follows a normal distribution with the same spread everywhere.", "X values are known exactly."];
  return out;
}

/** Pairs where the first model is a special case of the second, so the extra-sum-of-squares F test applies. */
const NESTED: [string, string][] = [
  ["log_agonist_3pl", "log_agonist_4pl"],
  ["log_inhibitor_3pl", "log_inhibitor_4pl"],
  ["log_agonist_4pl", "log_agonist_5pl"],
  ["log_agonist_normalized", "log_agonist_4pl"],
  ["log_inhibitor_normalized", "log_inhibitor_4pl"],
  ["one_phase_decay", "two_phase_decay"],
  ["michaelis_menten", "substrate_inhibition"],
  ["one_site_specific", "one_site_total"],
];

export function nestedPair(a: string, b: string): [string, string] | null {
  for (const [s, c] of NESTED) {
    if (s === a && c === b) return [a, b];
    if (s === b && c === a) return [b, a];
  }
  return null;
}

export const CURVE_MODEL_LIST = CURVE_MODELS;

const ciText = (ci: [number, number]) => {
  const lo = ci[0] === -Infinity ? "−∞ (not bounded)" : fmt(ci[0]);
  const hi = ci[1] === Infinity ? "+∞ (not bounded)" : fmt(ci[1]);
  return `${lo} to ${hi}`;
};

function paramRows(out: AnalysisOutput, params: ParamResult[], derived: CurveFit["derived"], ciLabel: string, sharedNames: string[] = []) {
  for (const p of params) {
    if (p.fixed) out.rows.push({ label: p.name, value: `${fmt(p.value)} (held constant)` });
    else out.rows.push({ label: `${p.name}${sharedNames.includes(p.name) ? " (shared)" : ""}`, value: `${fmt(p.value)} ± ${fmt(p.se)} (SE); ${ciLabel} ${ciText(p.ci)}` });
  }
  for (const d of derived) out.rows.push({ label: d.name, value: `${fmt(d.value)}; ${ciLabel} ${ciText(d.ci)}` });
}

function runCurveFit(a: Analysis, table: XYTable, out: AnalysisOutput): AnalysisOutput {
  const model: CurveModel = curveModel(a.options.model);
  const opts: CurveFitOptions = { weighting: a.options.weighting ?? "none", fixed: a.options.fixed ?? {}, ci: a.options.ci ?? "profile" };
  const sets = table.datasets.map((ds) => ({ name: ds.name, pts: pairs(table.x, ds.values) })).filter((s) => s.pts.length > 0);
  const shared = (a.options.shared ?? []).filter((p) => model.params.includes(p) && !(p in (opts.fixed ?? {})));
  const compareParams = (a.options.compareParams ?? []).filter((p) => model.params.includes(p) && !(p in (opts.fixed ?? {})));
  const parts: string[] = [];

  out.rows.push({ label: "Model", value: model.name }, { label: "Equation", value: model.equation });
  const fixedNames = Object.keys(opts.fixed ?? {}).filter((k) => model.params.includes(k));
  if (fixedNames.length) out.rows.push({ label: "Held constant", value: fixedNames.map((k) => `${k} = ${fmt(opts.fixed![k])}`).join(", ") });
  if (opts.weighting !== "none") out.rows.push({ label: "Weighting", value: opts.weighting === "1/Y2" ? "1/Y² (relative distances)" : "1/Y" });

  if (shared.length && sets.length > 1) {
    const g = fitGlobal(model, sets.map((s) => s.pts), shared, opts);
    out.rows.push({ label: "Global fit", value: `${shared.join(", ")} shared by all ${sets.length} data sets; asymptotic 95% CIs` });
    g.fits.forEach((f, di) => {
      out.rows.push({ label: sets[di].name, value: "", heading: true });
      paramRows(out, f.params, f.derived, "95% CI", shared);
      out.fits.push({ datasetIndex: table.datasets.findIndex((d) => d.name === sets[di].name), f: (x) => model.f(x, f.values) });
      const d = f.derived[0];
      if (d) parts.push(`${sets[di].name}: ${d.name} ${fmt(d.value)}`);
    });
    out.rows.push({ label: "Global fit", value: "", heading: true }, { label: "Sum of squares", value: fmt(g.ss) }, { label: "Degrees of freedom", value: String(g.df) }, { label: "AICc", value: fmt(g.aicc) });
  } else {
    sets.forEach((s) => {
      const di = table.datasets.findIndex((d) => d.name === s.name);
      out.rows.push({ label: s.name, value: "", heading: true });
      try {
        const r = fitCurve(model, s.pts, opts);
        const ciLabel = r.ciMethod === "profile" ? "95% CI (profile likelihood)" : "95% CI";
        paramRows(out, r.params, r.derived, ciLabel);
        out.rows.push(
          { label: "R squared", value: fmt(r.rSquared) },
          { label: opts.weighting === "none" ? "Sum of squares" : "Weighted sum of squares", value: fmt(r.ss) },
          { label: "Sy.x", value: fmt(r.syx) },
          { label: "Degrees of freedom", value: String(r.df) },
          { label: "AICc", value: fmt(r.aicc) },
          { label: "Converged", value: r.converged ? "Yes" : "No — check the data and the model" },
        );
        const unbounded = r.params.filter((p) => !p.fixed && (!Number.isFinite(p.ci[0]) || !Number.isFinite(p.ci[1])));
        if (unbounded.length)
          out.rows.push({ label: "Note", value: `The data do not define ${unbounded.map((p) => p.name).join(" or ")} on one side. Add points nearer that end of the curve, or hold it constant.` });
        if (model.xIsLog) {
          // A log-concentration midpoint whose interval runs far past the tested range is not really determined.
          const xs = s.pts.map((p) => p.x);
          const lo = Math.min(...xs) - 1;
          const hi = Math.max(...xs) + 1;
          const wide = r.params.filter((p) => !p.fixed && /^Log/.test(p.name) && Number.isFinite(p.ci[0]) && Number.isFinite(p.ci[1]) && (p.ci[0] < lo || p.ci[1] > hi));
          if (wide.length)
            out.rows.push({ label: "Note", value: `The confidence interval of ${wide.map((p) => p.name).join(" and ")} reaches more than 10-fold beyond the concentrations tested, so the data define it poorly. Test concentrations on both sides of the midpoint, or hold Top or Bottom constant.` });
        }
        const v = r.values;
        out.fits.push({ datasetIndex: di, f: (x) => model.f(x, v) });
        const d = r.derived[0];
        parts.push(d ? `${s.name}: ${d.name} ${fmt(d.value)} (95% CI ${ciText(d.ci)})` : `${s.name}: R² ${fmt(r.rSquared)}`);

        if (a.options.compareModel && a.options.compareModel !== model.id) {
          const other = curveModel(a.options.compareModel);
          const r2 = fitCurve(other, s.pts, { ...opts, ci: "asymptotic", fixed: {} });
          const nest = nestedPair(model.id, other.id);
          out.rows.push({ label: `Compared with: ${other.name}`, value: "", heading: true });
          if (nest) {
            const [simple, complex] = nest[0] === model.id ? [r, r2] : [r2, r];
            const c = compareFits(simple, complex);
            const simpleName = curveModel(nest[0]).name;
            const complexName = curveModel(nest[1]).name;
            out.rows.push(
              { label: "Extra-sum-of-squares F test", value: `F (${c.dfn}, ${c.dfd}) = ${fmt(c.f)}, ${pLine(c.p)}` },
              { label: "Preferred model (F test)", value: c.p < 0.05 ? complexName : simpleName },
            );
            out.rows.push({ label: "AICc", value: `probability ${fmt(c.probComplex * 100, 3)}% that ${complexName} is correct` });
          } else {
            const c = compareFits(r2, r);
            out.rows.push(
              { label: "AICc difference", value: `${fmt(c.deltaAicc)} (negative favours ${model.name})` },
              { label: "AICc", value: `probability ${fmt(c.probComplex * 100, 3)}% that ${model.name} is correct` },
              { label: "F test", value: "Not used: the models are not nested" },
            );
          }
        }
      } catch (e) {
        out.rows.push({ label: "Could not fit", value: e instanceof Error ? e.message : String(e) });
      }
    });
  }

  if (compareParams.length && sets.length > 1) {
    try {
      const sharedBase = shared.filter((p) => !compareParams.includes(p));
      const together = fitGlobal(model, sets.map((s) => s.pts), [...sharedBase, ...compareParams], opts);
      const apart = fitGlobal(model, sets.map((s) => s.pts), sharedBase, opts);
      const c = compareFits(together, apart);
      const what = compareParams.join(" and ");
      out.rows.push(
        { label: `Does ${what} differ between data sets?`, value: "", heading: true },
        { label: "Null hypothesis", value: `${what} is the same for all data sets` },
        { label: "Extra-sum-of-squares F test", value: `F (${c.dfn}, ${c.dfd}) = ${fmt(c.f)}, ${pLine(c.p)}` },
        { label: "Conclusion", value: c.p < 0.05 ? `${what} differs between data sets` : `No significant difference in ${what}; one shared value fits the data` },
        { label: "Shared value, if one fits all", value: compareParams.map((p) => `${p} = ${fmt(together.fits[0].values[model.params.indexOf(p)])}`).join(", ") },
      );
      parts.push(`${what} ${c.p < 0.05 ? "differs" : "does not differ significantly"} between data sets (P = ${formatP(c.p)})`);
    } catch (e) {
      out.rows.push({ label: "Comparison failed", value: e instanceof Error ? e.message : String(e) });
    }
  }

  out.summary = parts.length ? parts.join("; ") + "." : "No data to fit.";
  out.assumptions = [
    ...(model.xIsLog ? ["X values are the logarithm (base 10) of concentration."] : []),
    `The data follow the shape of the model: ${model.equation}.`,
    opts.weighting === "none"
      ? "Scatter around the curve follows a normal distribution with the same spread everywhere."
      : `Scatter grows with Y, so each point is weighted by ${opts.weighting === "1/Y2" ? "1/Y²" : "1/Y"}, using its measured Y value.`,
    opts.ci === "profile" && !shared.length
      ? "Confidence intervals use profile likelihood: they can be asymmetric and say when the data do not bound a parameter."
      : "Confidence intervals are asymptotic (best-fit value ± t × SE).",
  ];
  return out;
}
