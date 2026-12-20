// Nonlinear curve fitting: weighted Levenberg–Marquardt with several starting
// points, fixed (constrained) parameters, global fits that share parameters
// between data sets, profile-likelihood confidence intervals and model
// comparison (extra-sum-of-squares F test and AICc).
//
// The feature set (profile-likelihood intervals, shared-parameter global fits,
// F test / AICc comparison, 1/Y and 1/Y² weighting) follows SigCurve
// (github.com/jameshyojaelee/SigCurve, MIT licence, © James Lee). The code here
// is a separate, smaller implementation checked against SciPy in the tests.

import { fSf, tInv } from "./distributions";
import type { Point } from "./regression";
import type { CurveModel } from "./curvemodels";

export type Weighting = "none" | "1/Y" | "1/Y2";

export interface CurveFitOptions {
  weighting?: Weighting;
  /** Parameters held at a constant value instead of fitted, by name. */
  fixed?: Record<string, number>;
  confidence?: number;
  /** "profile" (default) gives asymmetric intervals that respect the shape of the curve. */
  ci?: "asymptotic" | "profile";
}

export interface ParamResult {
  name: string;
  value: number;
  fixed: boolean;
  se: number;
  /** Confidence interval. An infinite limit means the data do not bound the parameter on that side. */
  ci: [number, number];
}

export interface CurveFit {
  modelId: string;
  model: string;
  params: ParamResult[];
  /** Values of every parameter in model order, for drawing the curve. */
  values: number[];
  derived: { name: string; value: number; ci: [number, number] }[];
  ciMethod: "asymptotic" | "profile";
  weighting: Weighting;
  /** Weighted sum of squares (equal to the ordinary sum of squares without weighting). */
  ss: number;
  rSquared: number;
  syx: number;
  df: number;
  n: number;
  aicc: number;
  converged: boolean;
  iterations: number;
}

// ---------------------------------------------------------------- linear algebra

function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
    if (!(Math.abs(m[piv][c]) > 1e-300)) return null;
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
  return x.every(Number.isFinite) ? x : null;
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

// ---------------------------------------------------------------- core optimizer

/** A least-squares problem: weighted residuals as a function of the free parameters. */
interface Problem {
  k: number;
  residuals: (q: number[]) => number[];
}

const sumSq = (r: number[]) => r.reduce((s, v) => s + v * v, 0);

function jacobian(pr: Problem, q: number[], r0: number[]): number[][] {
  const J = r0.map(() => new Array<number>(pr.k).fill(0));
  for (let j = 0; j < pr.k; j++) {
    const h = 1e-7 * Math.max(1, Math.abs(q[j]));
    const up = [...q];
    const dn = [...q];
    up[j] += h;
    dn[j] -= h;
    const ru = pr.residuals(up);
    const rd = pr.residuals(dn);
    for (let i = 0; i < r0.length; i++) J[i][j] = (ru[i] - rd[i]) / (2 * h);
  }
  return J;
}

function normal(J: number[][], r: number[], k: number) {
  const JtJ = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const Jtr = new Array<number>(k).fill(0);
  for (let i = 0; i < J.length; i++) {
    const row = J[i];
    for (let a = 0; a < k; a++) {
      Jtr[a] -= row[a] * r[i];
      for (let b = a; b < k; b++) JtJ[a][b] += row[a] * row[b];
    }
  }
  for (let a = 0; a < k; a++) for (let b = 0; b < a; b++) JtJ[a][b] = JtJ[b][a];
  return { JtJ, Jtr };
}

interface LmResult {
  q: number[];
  ss: number;
  converged: boolean;
  iterations: number;
}

function levenbergMarquardt(pr: Problem, q0: number[], maxIter = 500): LmResult {
  let q = [...q0];
  let r = pr.residuals(q);
  let ss = sumSq(r);
  if (!Number.isFinite(ss)) return { q, ss: Infinity, converged: false, iterations: 0 };
  if (pr.k === 0) return { q, ss, converged: true, iterations: 0 };
  let lambda = 1e-3;
  let converged = false;
  let iter = 0;
  for (; iter < maxIter; iter++) {
    const J = jacobian(pr, q, r);
    const { JtJ, Jtr } = normal(J, r, pr.k);
    let improved = false;
    for (let tries = 0; tries < 40; tries++) {
      // Marquardt scaling: damp each parameter by its own curvature.
      const A = JtJ.map((row, i) => row.map((v, j) => (i === j ? v + lambda * Math.max(v, 1e-12) : v)));
      const step = solve(A, Jtr);
      if (!step) {
        lambda *= 10;
        continue;
      }
      const next = q.map((v, i) => v + step[i]);
      const rn = pr.residuals(next);
      const sn = sumSq(rn);
      if (Number.isFinite(sn) && sn <= ss) {
        const rel = (ss - sn) / Math.max(ss, 1e-300);
        const small = step.every((d, i) => Math.abs(d) <= 1e-10 * Math.max(1e-3, Math.abs(next[i])));
        q = next;
        r = rn;
        ss = sn;
        lambda = Math.max(lambda / 10, 1e-15);
        improved = true;
        if (rel < 1e-14 || small) converged = true;
        break;
      }
      lambda *= 10;
      if (lambda > 1e16) break;
    }
    if (!improved) {
      converged = true;
      break;
    }
    if (converged) break;
  }
  return { q, ss, converged, iterations: iter };
}

/** Runs the optimizer from each start and keeps the lowest sum of squares. */
function multiStart(pr: Problem, starts: number[][]): LmResult {
  let best: LmResult | null = null;
  for (const s of starts) {
    if (!s.every(Number.isFinite)) continue;
    const res = levenbergMarquardt(pr, s);
    if (Number.isFinite(res.ss) && (!best || res.ss < best.ss * (1 - 1e-12))) best = res;
  }
  if (!best) throw new Error("The fit could not start. Check that the data contain numbers and suit this model.");
  return best;
}

function weightOf(y: number, weighting: Weighting, floor: number): number {
  if (weighting === "none") return 1;
  const a = Math.max(Math.abs(y), floor);
  return weighting === "1/Y" ? 1 / a : 1 / (a * a);
}

function yFloor(points: readonly Point[]) {
  const m = Math.max(...points.map((p) => Math.abs(p.y)));
  return Math.max(m * 1e-6, 1e-300);
}

/** AICc as Prism reports it: K counts the fitted parameters plus one (for the residual variance). */
export function aicc(ss: number, n: number, kParams: number): number {
  const K = kParams + 1;
  if (n - K - 1 <= 0 || !(ss > 0)) return NaN;
  return n * Math.log(ss / n) + 2 * K + (2 * K * (K + 1)) / (n - K - 1);
}

// ---------------------------------------------------------------- single fit

function buildStarts(model: CurveModel, points: readonly Point[]): number[][] {
  const g = model.guess(points);
  const starts = [g, ...(model.extraStarts?.(g) ?? [])];
  // Two deterministic perturbations help when the first guess sits in a poor basin.
  starts.push(g.map((v, i) => v * (i % 2 ? 1.3 : 0.7) + (v === 0 ? 0.1 : 0)));
  starts.push(g.map((v, i) => v * (i % 2 ? 0.7 : 1.3) - (v === 0 ? 0.1 : 0)));
  return starts;
}

/** Sets up a single-curve problem over the free parameters. */
function singleProblem(model: CurveModel, points: readonly Point[], free: number[], full: number[], weighting: Weighting): Problem {
  const floor = yFloor(points);
  const sw = points.map((p) => Math.sqrt(weightOf(p.y, weighting, floor)));
  const expand = (q: number[]) => {
    const p = [...full];
    free.forEach((idx, j) => (p[idx] = q[j]));
    return p;
  };
  return {
    k: free.length,
    residuals: (q) => {
      const p = expand(q);
      return points.map((pt, i) => (pt.y - model.f(pt.x, p)) * sw[i]);
    },
  };
}

export function fitCurve(model: CurveModel, points: readonly Point[], options: CurveFitOptions = {}): CurveFit {
  const weighting = options.weighting ?? "none";
  const confidence = options.confidence ?? 0.95;
  const ciMethod = options.ci ?? "profile";
  const fixed = options.fixed ?? {};
  const isFixed = model.params.map((p) => Object.prototype.hasOwnProperty.call(fixed, p) && Number.isFinite(fixed[p]));
  const free = model.params.map((_, i) => i).filter((i) => !isFixed[i]);
  const n = points.length;
  if (n <= free.length) throw new Error(`This model fits ${free.length} parameters, so it needs more than ${free.length} points.`);

  const starts = buildStarts(model, points).map((s) => s.map((v, i) => (isFixed[i] ? fixed[model.params[i]] : v)));
  const base = starts[0];
  const pr = singleProblem(model, points, free, base, weighting);
  const best = multiStart(
    pr,
    starts.map((s) => free.map((i) => s[i])),
  );
  const values = [...base];
  free.forEach((idx, j) => (values[idx] = best.q[j]));

  const df = n - free.length;
  const s2 = best.ss / df;
  const r0 = pr.residuals(best.q);
  const J = jacobian(pr, best.q, r0);
  const { JtJ } = normal(J, r0, free.length);
  const cov = invert(JtJ);
  const seFree = cov ? cov.map((row, i) => Math.sqrt(Math.max(0, row[i] * s2))) : free.map(() => NaN);
  const tc = tInv(1 - (1 - confidence) / 2, df);

  const params: ParamResult[] = model.params.map((name, i) => {
    if (isFixed[i]) return { name, value: values[i], fixed: true, se: 0, ci: [values[i], values[i]] };
    const j = free.indexOf(i);
    const se = seFree[j];
    return { name, value: values[i], fixed: false, se, ci: [values[i] - tc * se, values[i] + tc * se] };
  });

  if (ciMethod === "profile") {
    const threshold = best.ss * (1 + (tc * tc) / df);
    free.forEach((idx, j) => {
      params[idx].ci = profileInterval(
        (v, from) => {
          // Re-fit every other free parameter with this one held at v.
          const others = free.filter((_, m) => m !== j);
          const full = [...values];
          full[idx] = v;
          const sub = singleProblem(model, points, others, full, weighting);
          const res = levenbergMarquardt(sub, others.map((o) => from[o]), 200);
          const out = [...full];
          others.forEach((o, m) => (out[o] = res.q[m]));
          return { ss: res.ss, values: out };
        },
        values,
        idx,
        seFree[j],
        threshold,
      );
    });
  }

  const my = points.reduce((s, p) => s + p.y, 0) / n;
  const sst = points.reduce((s, p) => s + (p.y - my) ** 2, 0);
  const ssu = points.reduce((s, p) => s + (p.y - model.f(p.x, values)) ** 2, 0);

  return {
    modelId: model.id,
    model: model.name,
    params,
    values,
    derived: derivedValues(model, params),
    ciMethod,
    weighting,
    ss: best.ss,
    rSquared: sst === 0 ? 1 : 1 - ssu / sst,
    syx: Math.sqrt(s2),
    df,
    n,
    aicc: aicc(best.ss, n, free.length),
    converged: best.converged,
    iterations: best.iterations,
  };
}

function derivedValues(model: CurveModel, params: ParamResult[]) {
  return (model.derived ?? []).flatMap((d) => {
    const p = params.find((x) => x.name === d.param);
    if (!p) return [];
    const a = d.fn(p.ci[0]);
    const b = d.fn(p.ci[1]);
    // A monotonic transform maps limits to limits; sort in case it is decreasing.
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    return [{ name: d.name, value: d.fn(p.value), ci: [lo, hi] as [number, number] }];
  });
}

// ---------------------------------------------------------------- profile likelihood

type Refit = (v: number, from: number[]) => { ss: number; values: number[] };

/**
 * Profile-likelihood interval for one parameter: all values whose best constrained
 * sum of squares stays below SSmin × (1 + F(1, df) / df). Returns ±Infinity on a side
 * where the data never push the sum of squares over that threshold.
 */
function profileInterval(refit: Refit, best: number[], idx: number, se: number, threshold: number): [number, number] {
  const v0 = best[idx];
  const step0 = Number.isFinite(se) && se > 0 ? se : Math.max(Math.abs(v0) * 0.1, 0.1);
  const side = (dir: 1 | -1): number => {
    let inside = { v: v0, values: best };
    let step = step0;
    for (let k = 0; k < 40; k++) {
      const v = inside.v + dir * step;
      const r = refit(v, inside.values);
      if (!Number.isFinite(r.ss) || r.ss > threshold) {
        // Bisect between inside.v and v.
        let lo = inside.v;
        let hi = v;
        let from = inside.values;
        for (let b = 0; b < 50; b++) {
          const mid = (lo + hi) / 2;
          const rm = refit(mid, from);
          if (Number.isFinite(rm.ss) && rm.ss <= threshold) {
            lo = mid;
            from = rm.values;
          } else hi = mid;
          if (Math.abs(hi - lo) <= 1e-10 * Math.max(1, Math.abs(lo))) break;
        }
        return (lo + hi) / 2;
      }
      inside = { v, values: r.values };
      step *= 2;
      if (Math.abs(v - v0) > 1e6 * Math.max(1, Math.abs(v0), step0)) break;
    }
    return dir * Infinity;
  };
  return [side(-1), side(1)];
}

// ---------------------------------------------------------------- global fits

export interface GlobalFit {
  modelId: string;
  shared: string[];
  /** One result per data set; shared parameters repeat the same value. */
  fits: { params: ParamResult[]; values: number[]; derived: CurveFit["derived"] }[];
  ss: number;
  df: number;
  n: number;
  aicc: number;
  converged: boolean;
}

/**
 * Fits one model to several data sets at once. Parameters named in `shared` take a
 * single value across all data sets; the rest are fitted separately for each.
 * Confidence intervals are asymptotic.
 */
export function fitGlobal(model: CurveModel, datasets: readonly (readonly Point[])[], shared: string[], options: CurveFitOptions = {}): GlobalFit {
  const weighting = options.weighting ?? "none";
  const confidence = options.confidence ?? 0.95;
  const fixed = options.fixed ?? {};
  const isFixed = model.params.map((p) => Object.prototype.hasOwnProperty.call(fixed, p) && Number.isFinite(fixed[p]));
  const sets = datasets.filter((d) => d.length > 0);
  if (sets.length === 0) throw new Error("No data to fit.");
  // Start from separate fits so each data set begins near its own optimum.
  const indiv = sets.map((pts) => fitCurve(model, pts, { weighting, fixed, ci: "asymptotic" }).values);

  // Parameter layout: shared free parameters first, then each data set's own free parameters.
  const sharedIdx = model.params.map((_, i) => i).filter((i) => !isFixed[i] && shared.includes(model.params[i]));
  const ownIdx = model.params.map((_, i) => i).filter((i) => !isFixed[i] && !shared.includes(model.params[i]));
  const k = sharedIdx.length + ownIdx.length * sets.length;
  const unpack = (q: number[], d: number) => {
    const p = model.params.map((name, i) => (isFixed[i] ? fixed[name] : 0));
    sharedIdx.forEach((idx, j) => (p[idx] = q[j]));
    ownIdx.forEach((idx, j) => (p[idx] = q[sharedIdx.length + d * ownIdx.length + j]));
    return p;
  };
  const sw = sets.map((pts) => {
    const floor = yFloor(pts);
    return pts.map((p) => Math.sqrt(weightOf(p.y, weighting, floor)));
  });
  const pr: Problem = {
    k,
    residuals: (q) => sets.flatMap((pts, d) => {
      const p = unpack(q, d);
      return pts.map((pt, i) => (pt.y - model.f(pt.x, p)) * sw[d][i]);
    }),
  };
  const start = [
    ...sharedIdx.map((idx) => indiv.reduce((s, v) => s + v[idx], 0) / indiv.length),
    ...indiv.flatMap((v) => ownIdx.map((idx) => v[idx])),
  ];
  const best = multiStart(pr, [start]);
  const n = sets.reduce((s, d) => s + d.length, 0);
  if (n <= k) throw new Error("Too few points for this global fit.");
  const df = n - k;
  const r0 = pr.residuals(best.q);
  const J = jacobian(pr, best.q, r0);
  const { JtJ } = normal(J, r0, k);
  const cov = invert(JtJ);
  const s2 = best.ss / df;
  const se = cov ? cov.map((row, i) => Math.sqrt(Math.max(0, row[i] * s2))) : new Array<number>(k).fill(NaN);
  const tc = tInv(1 - (1 - confidence) / 2, df);
  const fits = sets.map((_, d) => {
    const values = unpack(best.q, d);
    const params: ParamResult[] = model.params.map((name, i) => {
      if (isFixed[i]) return { name, value: values[i], fixed: true, se: 0, ci: [values[i], values[i]] };
      const qi = sharedIdx.includes(i) ? sharedIdx.indexOf(i) : sharedIdx.length + d * ownIdx.length + ownIdx.indexOf(i);
      return { name, value: values[i], fixed: false, se: se[qi], ci: [values[i] - tc * se[qi], values[i] + tc * se[qi]] };
    });
    return { params, values, derived: derivedValues(model, params) };
  });
  return { modelId: model.id, shared, fits, ss: best.ss, df, n, aicc: aicc(best.ss, n, k), converged: best.converged };
}

// ---------------------------------------------------------------- comparison

export interface ModelComparison {
  /** Extra-sum-of-squares F test; only meaningful when the simpler model is a special case of the other. */
  f: number;
  dfn: number;
  dfd: number;
  p: number;
  /** AICc of the more complex model minus that of the simpler one (negative favours the complex model). */
  deltaAicc: number;
  /** Probability, by AICc, that the more complex model is correct. */
  probComplex: number;
}

export function compareFits(simple: { ss: number; df: number; aicc: number }, complex: { ss: number; df: number; aicc: number }): ModelComparison {
  const dfn = simple.df - complex.df;
  const dfd = complex.df;
  const f = dfn > 0 && complex.ss > 0 ? (simple.ss - complex.ss) / dfn / (complex.ss / dfd) : NaN;
  const p = Number.isFinite(f) ? fSf(Math.max(f, 0), dfn, dfd) : NaN;
  const deltaAicc = complex.aicc - simple.aicc;
  const e = Math.exp(-0.5 * deltaAicc);
  return { f, dfn, dfd, p, deltaAicc, probComplex: e / (1 + e) };
}

/**
 * Tests whether a parameter differs between data sets: compares one global fit
 * sharing those parameters with separate fits (the same as a global fit sharing nothing).
 */
export function compareShared(model: CurveModel, datasets: readonly (readonly Point[])[], shared: string[], options: CurveFitOptions = {}) {
  const together = fitGlobal(model, datasets, shared, options);
  const apart = fitGlobal(model, datasets, [], options);
  return { together, apart, comparison: compareFits(together, apart) };
}
