import { tInv, tTwoSidedP } from "./distributions";

export interface Point {
  x: number;
  y: number;
}

/** Collects (x, y) pairs, skipping any row where x or any y is blank. Replicate Y values become separate points. */
export function pairs(xs: ReadonlyArray<number | null>, ys: ReadonlyArray<ReadonlyArray<number | null>>): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    if (typeof x !== "number" || !Number.isFinite(x)) continue;
    for (const col of ys) {
      const y = col[i];
      if (typeof y === "number" && Number.isFinite(y)) out.push({ x, y });
    }
  }
  return out;
}

export interface LinearFit {
  model: "linear";
  slope: number;
  intercept: number;
  slopeSE: number;
  interceptSE: number;
  slopeCI: [number, number];
  interceptCI: [number, number];
  xIntercept: number;
  rSquared: number;
  syx: number;
  f: number;
  dfn: number;
  dfd: number;
  p: number; // is the slope significantly non-zero?
  n: number;
}

export function linearRegression(points: readonly Point[], confidence = 0.95): LinearFit {
  const n = points.length;
  if (n < 3) throw new Error("Linear regression needs at least three points.");
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
    syy += (p.y - my) ** 2;
  }
  if (sxx === 0) throw new Error("All X values are the same.");
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let ssr = 0;
  for (const p of points) ssr += (p.y - (intercept + slope * p.x)) ** 2;
  const df = n - 2;
  const s2 = ssr / df;
  const slopeSE = Math.sqrt(s2 / sxx);
  const interceptSE = Math.sqrt(s2 * (1 / n + (mx * mx) / sxx));
  const tc = tInv(1 - (1 - confidence) / 2, df);
  const t = slope / slopeSE;
  return {
    model: "linear",
    slope,
    intercept,
    slopeSE,
    interceptSE,
    slopeCI: [slope - tc * slopeSE, slope + tc * slopeSE],
    interceptCI: [intercept - tc * interceptSE, intercept + tc * interceptSE],
    xIntercept: -intercept / slope,
    rSquared: syy === 0 ? 1 : 1 - ssr / syy,
    syx: Math.sqrt(s2),
    f: t * t,
    dfn: 1,
    dfd: df,
    p: tTwoSidedP(t, df),
    n,
  };
}

// ---------------------------------------------------------------------------
// Nonlinear regression (Levenberg–Marquardt).

export interface NonlinearModel {
  name: string;
  params: string[];
  f: (x: number, p: number[]) => number;
  guess: (points: readonly Point[]) => number[];
}

/** log(agonist) vs. response, variable slope (four parameters). X is log10 of concentration. */
export const fourParamLogistic: NonlinearModel = {
  name: "log(agonist) vs. response, variable slope (four parameters)",
  params: ["Bottom", "Top", "LogEC50", "HillSlope"],
  f: (x, [bottom, top, logEC50, hill]) => bottom + (top - bottom) / (1 + Math.pow(10, (logEC50 - x) * hill)),
  guess: (points) => {
    const sorted = [...points].sort((a, b) => a.x - b.x);
    const ys = sorted.map((p) => p.y);
    const lowXMean = mean(ys.slice(0, Math.max(1, Math.floor(ys.length / 4))));
    const highXMean = mean(ys.slice(-Math.max(1, Math.floor(ys.length / 4))));
    const rising = highXMean >= lowXMean;
    const bottom = Math.min(...ys);
    const top = Math.max(...ys);
    const half = (bottom + top) / 2;
    // X where the data cross the half-way response, by linear interpolation on sorted X.
    let logEC50 = (sorted[0].x + sorted[sorted.length - 1].x) / 2;
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1];
      const b = sorted[i];
      if ((a.y - half) * (b.y - half) <= 0 && a.y !== b.y) {
        logEC50 = a.x + ((half - a.y) * (b.x - a.x)) / (b.y - a.y);
        break;
      }
    }
    return [bottom, top, logEC50, rising ? 1 : -1];
  },
};

function mean(x: number[]): number {
  return x.reduce((s, v) => s + v, 0) / x.length;
}

export interface NonlinearFit {
  model: string;
  params: string[];
  values: number[];
  se: number[];
  ci: [number, number][];
  rSquared: number;
  ssr: number;
  syx: number;
  df: number;
  n: number;
  converged: boolean;
  iterations: number;
  /** Derived values, such as EC50 for the dose-response model. */
  derived: Record<string, number>;
}

function solve(a: number[][], b: number[]): number[] | null {
  // Gaussian elimination with partial pivoting.
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
    if (Math.abs(m[piv][c]) < 1e-300) return null;
    [m[c], m[piv]] = [m[piv], m[c]];
    for (let r = c + 1; r < n; r++) {
      const fct = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= fct * m[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r][n];
    for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k];
    x[r] = s / m[r][r];
  }
  return x;
}

function invert(a: number[][]): number[][] | null {
  const n = a.length;
  const cols: number[][] = [];
  for (let i = 0; i < n; i++) {
    const e = new Array<number>(n).fill(0);
    e[i] = 1;
    const c = solve(a, e);
    if (!c) return null;
    cols.push(c);
  }
  return a.map((_, r) => cols.map((c) => c[r]));
}

export function nonlinearFit(model: NonlinearModel, points: readonly Point[], confidence = 0.95, start?: number[]): NonlinearFit {
  const n = points.length;
  const k = model.params.length;
  if (n <= k) throw new Error(`This model needs more than ${k} points.`);
  let p = start ?? model.guess(points);
  const ssrOf = (q: number[]) => {
    let s = 0;
    for (const pt of points) {
      const r = pt.y - model.f(pt.x, q);
      s += r * r;
    }
    return s;
  };
  const jacobian = (q: number[]) =>
    points.map((pt) =>
      q.map((v, j) => {
        const h = 1e-7 * Math.max(1, Math.abs(v));
        const up = [...q];
        const dn = [...q];
        up[j] += h;
        dn[j] -= h;
        return (model.f(pt.x, up) - model.f(pt.x, dn)) / (2 * h);
      }),
    );
  let ssr = ssrOf(p);
  let lambda = 1e-3;
  let converged = false;
  let iter = 0;
  for (; iter < 1000; iter++) {
    const J = jacobian(p);
    const r = points.map((pt) => pt.y - model.f(pt.x, p));
    const JtJ = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => J.reduce((s, row) => s + row[i] * row[j], 0)));
    const Jtr = Array.from({ length: k }, (_, i) => J.reduce((s, row, idx) => s + row[i] * r[idx], 0));
    let improved = false;
    for (let tries = 0; tries < 30; tries++) {
      const A = JtJ.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-12 : v)));
      const step = solve(A, Jtr);
      if (!step) {
        lambda *= 10;
        continue;
      }
      const next = p.map((v, i) => v + step[i]);
      const s = ssrOf(next);
      if (Number.isFinite(s) && s <= ssr) {
        const rel = (ssr - s) / Math.max(ssr, 1e-300);
        p = next;
        ssr = s;
        lambda = Math.max(lambda / 10, 1e-12);
        improved = true;
        if (rel < 1e-12 || step.every((d, i) => Math.abs(d) <= 1e-10 * Math.max(1, Math.abs(p[i])))) converged = true;
        break;
      }
      lambda *= 10;
    }
    if (!improved) {
      converged = true;
      break;
    }
    if (converged) break;
  }
  const df = n - k;
  const s2 = ssr / df;
  const J = jacobian(p);
  const JtJ = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => J.reduce((s, row) => s + row[i] * row[j], 0)));
  const cov = invert(JtJ);
  const se = cov ? cov.map((row, i) => Math.sqrt(Math.max(0, row[i] * s2))) : p.map(() => NaN);
  const tc = tInv(1 - (1 - confidence) / 2, df);
  const my = points.reduce((s, pt) => s + pt.y, 0) / n;
  const sst = points.reduce((s, pt) => s + (pt.y - my) ** 2, 0);
  const derived: Record<string, number> = {};
  const iLog = model.params.indexOf("LogEC50");
  if (iLog >= 0) derived.EC50 = Math.pow(10, p[iLog]);
  return {
    model: model.name,
    params: model.params,
    values: p,
    se,
    ci: p.map((v, i) => [v - tc * se[i], v + tc * se[i]] as [number, number]),
    rSquared: sst === 0 ? 1 : 1 - ssr / sst,
    ssr,
    syx: Math.sqrt(s2),
    df,
    n,
    converged,
    iterations: iter,
    derived,
  };
}
