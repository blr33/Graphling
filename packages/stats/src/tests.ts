import { clean, mean, variance } from "./descriptive";
import { dunnettSf, fSf, normSf, ptukeySf, tInv, tTwoSidedP } from "./distributions";

export type Significance = "ns" | "*" | "**" | "***" | "****";

/** Asterisk summary using the common life-science thresholds. */
export function stars(p: number): Significance {
  if (p < 0.0001) return "****";
  if (p < 0.001) return "***";
  if (p < 0.01) return "**";
  if (p < 0.05) return "*";
  return "ns";
}

/** Formats a P value the way most journals expect: four decimals, or "<0.0001". */
export function formatP(p: number): string {
  if (!Number.isFinite(p)) return "—";
  if (p < 0.0001) return "<0.0001";
  return p.toFixed(4);
}

export interface TTestResult {
  test: "unpaired t test" | "Welch's t test" | "paired t test";
  t: number;
  df: number;
  p: number;
  meanDiff: number; // mean of B minus mean of A (paired: mean of B − A differences)
  ciLow: number;
  ciHigh: number;
  rSquared: number;
  nA: number;
  nB: number;
}

/** Unpaired t test comparing two columns. welch = true does not assume equal variances. */
export function unpairedTTest(aIn: ReadonlyArray<number | null>, bIn: ReadonlyArray<number | null>, welch = false, confidence = 0.95): TTestResult {
  const a = clean(aIn);
  const b = clean(bIn);
  if (a.length < 2 || b.length < 2) throw new Error("Each group needs at least two values.");
  const na = a.length;
  const nb = b.length;
  const va = variance(a);
  const vb = variance(b);
  const diff = mean(b) - mean(a);
  let se: number;
  let df: number;
  if (welch) {
    const sa = va / na;
    const sb = vb / nb;
    se = Math.sqrt(sa + sb);
    df = (sa + sb) ** 2 / (sa * sa / (na - 1) + sb * sb / (nb - 1));
  } else {
    df = na + nb - 2;
    const pooled = ((na - 1) * va + (nb - 1) * vb) / df;
    se = Math.sqrt(pooled * (1 / na + 1 / nb));
  }
  const t = diff / se;
  const tc = tInv(1 - (1 - confidence) / 2, df);
  return {
    test: welch ? "Welch's t test" : "unpaired t test",
    t,
    df,
    p: tTwoSidedP(t, df),
    meanDiff: diff,
    ciLow: diff - tc * se,
    ciHigh: diff + tc * se,
    rSquared: (t * t) / (t * t + df),
    nA: na,
    nB: nb,
  };
}

/** Paired t test. Rows where either value is blank are dropped. */
export function pairedTTest(aIn: ReadonlyArray<number | null>, bIn: ReadonlyArray<number | null>, confidence = 0.95): TTestResult {
  const d: number[] = [];
  const len = Math.min(aIn.length, bIn.length);
  for (let i = 0; i < len; i++) {
    const x = aIn[i];
    const y = bIn[i];
    if (typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)) d.push(y - x);
  }
  if (d.length < 2) throw new Error("A paired t test needs at least two complete pairs.");
  const n = d.length;
  const md = mean(d);
  const se = Math.sqrt(variance(d) / n);
  const df = n - 1;
  const t = md / se;
  const tc = tInv(1 - (1 - confidence) / 2, df);
  return {
    test: "paired t test",
    t,
    df,
    p: tTwoSidedP(t, df),
    meanDiff: md,
    ciLow: md - tc * se,
    ciHigh: md + tc * se,
    rSquared: (t * t) / (t * t + df),
    nA: n,
    nB: n,
  };
}

export interface MannWhitneyResult {
  test: "Mann-Whitney test";
  u: number; // the smaller of U1 and U2, as usually reported
  p: number;
  method: "exact" | "normal approximation";
  medianA: number;
  medianB: number;
  nA: number;
  nB: number;
}

function ranks(values: number[]): { ranks: number[]; tieTerm: number; hasTies: boolean } {
  const idx = values.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
  const r = new Array<number>(values.length);
  let tieTerm = 0;
  let hasTies = false;
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    const t = j - i + 1;
    if (t > 1) {
      hasTies = true;
      tieTerm += t * t * t - t;
    }
    i = j + 1;
  }
  return { ranks: r, tieTerm, hasTies };
}

/** Number of arrangements giving each value of U, for the exact test (no ties). */
function uDistribution(n1: number, n2: number): number[] {
  // f[i][j][u]: computed iteratively with the standard recurrence on (n1, n2).
  let prev: number[][] = [];
  for (let j = 0; j <= n2; j++) prev.push([1]);
  for (let i = 1; i <= n1; i++) {
    const cur: number[][] = [[1]];
    for (let j = 1; j <= n2; j++) {
      // f(i, j, u) = f(i-1, j, u-j) + f(i, j-1, u)
      const a = prev[j];
      const b = cur[j - 1];
      const len = i * j + 1;
      const row = new Array<number>(len).fill(0);
      for (let u = 0; u < len; u++) {
        row[u] = (u - j >= 0 && u - j < a.length ? a[u - j] : 0) + (u < b.length ? b[u] : 0);
      }
      cur.push(row);
    }
    prev = cur;
  }
  return prev[n2];
}

export function mannWhitney(aIn: ReadonlyArray<number | null>, bIn: ReadonlyArray<number | null>): MannWhitneyResult {
  const a = clean(aIn);
  const b = clean(bIn);
  if (a.length < 1 || b.length < 1) throw new Error("Each group needs at least one value.");
  const n1 = a.length;
  const n2 = b.length;
  const { ranks: r, tieTerm, hasTies } = ranks([...a, ...b]);
  let r1 = 0;
  for (let i = 0; i < n1; i++) r1 += r[i];
  const u1 = r1 - (n1 * (n1 + 1)) / 2;
  const u2 = n1 * n2 - u1;
  const uMax = Math.max(u1, u2);
  const med = (x: number[]) => {
    const s = [...x].sort((p, q) => p - q);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  let p: number;
  let method: MannWhitneyResult["method"];
  if (!hasTies && n1 <= 50 && n2 <= 50) {
    const counts = uDistribution(n1, n2);
    let total = 0;
    let upper = 0;
    for (let u = 0; u < counts.length; u++) {
      total += counts[u];
      if (u >= uMax) upper += counts[u];
    }
    p = Math.min(1, (2 * upper) / total);
    method = "exact";
  } else {
    const n = n1 + n2;
    const mu = (n1 * n2) / 2;
    const sigma = Math.sqrt(((n1 * n2) / 12) * (n + 1 - tieTerm / (n * (n - 1))));
    const z = (uMax - mu - 0.5) / sigma;
    p = Math.min(1, 2 * normSf(z));
    method = "normal approximation";
  }
  return { test: "Mann-Whitney test", u: Math.min(u1, u2), p, method, medianA: med(a), medianB: med(b), nA: n1, nB: n2 };
}

export interface Comparison {
  a: number; // index of first group
  b: number; // index of second group
  meanDiff: number; // mean(a) - mean(b)
  statistic: number; // q for Tukey, |t| for Dunnett
  p: number; // multiplicity-adjusted P value
  summary: Significance;
}

export interface AnovaResult {
  test: "one-way ANOVA";
  f: number;
  dfBetween: number;
  dfWithin: number;
  ssBetween: number;
  ssWithin: number;
  msWithin: number;
  p: number;
  rSquared: number;
  posthoc: "Tukey" | "Dunnett" | "none";
  comparisons: Comparison[];
}

export interface AnovaOptions {
  posthoc?: "Tukey" | "Dunnett" | "none";
  /** Index of the control group for Dunnett's test. */
  control?: number;
}

/** Ordinary one-way ANOVA with optional Tukey or Dunnett multiple comparisons. */
export function oneWayAnova(groupsIn: ReadonlyArray<ReadonlyArray<number | null>>, opts: AnovaOptions = {}): AnovaResult {
  const groups = groupsIn.map((g) => clean(g));
  if (groups.length < 2) throw new Error("One-way ANOVA needs at least two groups.");
  if (groups.some((g) => g.length < 1)) throw new Error("Every group needs at least one value.");
  const k = groups.length;
  const ns = groups.map((g) => g.length);
  const N = ns.reduce((s, v) => s + v, 0);
  const means = groups.map(mean);
  const grand = groups.flat().reduce((s, v) => s + v, 0) / N;
  let ssB = 0;
  let ssW = 0;
  groups.forEach((g, i) => {
    ssB += ns[i] * (means[i] - grand) ** 2;
    for (const v of g) ssW += (v - means[i]) ** 2;
  });
  const dfB = k - 1;
  const dfW = N - k;
  if (dfW < 1) throw new Error("Not enough values to estimate the variance within groups.");
  const msW = ssW / dfW;
  const f = ssB / dfB / msW;
  const posthoc = opts.posthoc ?? "none";
  const comparisons: Comparison[] = [];
  if (posthoc === "Tukey") {
    for (let i = 0; i < k; i++) {
      for (let j = i + 1; j < k; j++) {
        const diff = means[i] - means[j];
        const q = Math.abs(diff) / Math.sqrt((msW / 2) * (1 / ns[i] + 1 / ns[j]));
        const p = ptukeySf(q, k, dfW);
        comparisons.push({ a: i, b: j, meanDiff: diff, statistic: q, p, summary: stars(p) });
      }
    }
  } else if (posthoc === "Dunnett") {
    const c = opts.control ?? 0;
    const others = [...Array(k).keys()].filter((i) => i !== c);
    const lambdas = others.map((i) => Math.sqrt(ns[i] / (ns[i] + ns[c])));
    for (const i of others) {
      const diff = means[c] - means[i];
      const t = Math.abs(diff) / Math.sqrt(msW * (1 / ns[i] + 1 / ns[c]));
      const p = dunnettSf(t, lambdas, dfW);
      comparisons.push({ a: c, b: i, meanDiff: diff, statistic: t, p, summary: stars(p) });
    }
  }
  return {
    test: "one-way ANOVA",
    f,
    dfBetween: dfB,
    dfWithin: dfW,
    ssBetween: ssB,
    ssWithin: ssW,
    msWithin: msW,
    p: fSf(f, dfB, dfW),
    rSquared: ssB / (ssB + ssW),
    posthoc,
    comparisons,
  };
}
