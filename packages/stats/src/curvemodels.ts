// Library of nonlinear regression models.
//
// The equations follow the standard forms used in pharmacology and biochemistry
// (the same forms GraphPad Prism documents). The choice of models and the
// five-parameter asymmetric form were informed by SigCurve
// (github.com/jameshyojaelee/SigCurve, MIT licence, © James Lee).

import type { Point } from "./regression";

export type ModelGroup = "Dose-response" | "Enzyme kinetics" | "Binding" | "Exponential" | "Growth" | "Other";

export interface DerivedValue {
  /** Name shown in results, such as "EC50". */
  name: string;
  /** The fitted parameter it comes from. */
  param: string;
  /** A monotonic function of that parameter, so its confidence limits transform too. */
  fn: (v: number) => number;
}

export interface CurveModel {
  id: string;
  name: string;
  group: ModelGroup;
  /** One plain-English line shown in the Analyze dialog. */
  description: string;
  /** The equation, as text. */
  equation: string;
  params: string[];
  f: (x: number, p: readonly number[]) => number;
  guess: (points: readonly Point[]) => number[];
  /** True when X must be the logarithm (base 10) of concentration. */
  xIsLog?: boolean;
  derived?: DerivedValue[];
  /** Extra starting points tried alongside the guess (multi-start fitting). */
  extraStarts?: (guess: number[]) => number[][];
}

// ---------- helpers for initial values ----------

const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;

function sortedByX(points: readonly Point[]) {
  return [...points].sort((a, b) => a.x - b.x);
}

/** Mean Y of the lowest-X quarter and highest-X quarter of the points. */
function ends(points: readonly Point[]) {
  const s = sortedByX(points);
  const q = Math.max(1, Math.floor(s.length / 4));
  return { low: mean(s.slice(0, q).map((p) => p.y)), high: mean(s.slice(-q).map((p) => p.y)), sorted: s };
}

/** X where the data first cross a Y level, by linear interpolation along sorted X. */
function crossing(sorted: Point[], level: number) {
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if ((a.y - level) * (b.y - level) <= 0 && a.y !== b.y) return a.x + ((level - a.y) * (b.x - a.x)) / (b.y - a.y);
  }
  return (sorted[0].x + sorted[sorted.length - 1].x) / 2;
}

function sigmoidGuess(points: readonly Point[]) {
  const { low, high, sorted } = ends(points);
  const ys = points.map((p) => p.y);
  const bottom = Math.min(...ys);
  const top = Math.max(...ys);
  const mid = crossing(sorted, (bottom + top) / 2);
  return { bottom, top, mid, rising: high >= low };
}

function slopeStarts(iHill: number) {
  return (g: number[]) =>
    [0.3, 3].map((k) => {
      const s = [...g];
      s[iHill] = g[iHill] * k;
      return s;
    });
}

/** Rate constant guess for exponential curves: 1 / (one third of the X span). */
function rateGuess(points: readonly Point[]) {
  const xs = points.map((p) => p.x);
  const span = Math.max(...xs) - Math.min(...xs);
  return span > 0 ? 3 / span : 1;
}

const pow10 = (v: number) => Math.pow(10, v);
const LN2 = Math.LN2;

// ---------- models ----------

export const CURVE_MODELS: CurveModel[] = [
  {
    id: "log_agonist_4pl",
    name: "log(agonist) vs. response, variable slope (four parameters)",
    group: "Dose-response",
    description: "Sigmoidal curve rising (or falling) with log concentration. Reports EC50 and Hill slope.",
    equation: "Y = Bottom + (Top − Bottom) / (1 + 10^((LogEC50 − X) × HillSlope))",
    params: ["Bottom", "Top", "LogEC50", "HillSlope"],
    xIsLog: true,
    f: (x, [b, t, l, h]) => b + (t - b) / (1 + Math.pow(10, (l - x) * h)),
    guess: (pts) => {
      const g = sigmoidGuess(pts);
      return [g.bottom, g.top, g.mid, g.rising ? 1 : -1];
    },
    extraStarts: slopeStarts(3),
    derived: [{ name: "EC50", param: "LogEC50", fn: pow10 }],
  },
  {
    id: "log_inhibitor_4pl",
    name: "log(inhibitor) vs. response, variable slope (four parameters)",
    group: "Dose-response",
    description: "Sigmoidal curve falling with log concentration. Reports IC50 and a positive Hill slope.",
    equation: "Y = Bottom + (Top − Bottom) / (1 + 10^((X − LogIC50) × HillSlope))",
    params: ["Bottom", "Top", "LogIC50", "HillSlope"],
    xIsLog: true,
    f: (x, [b, t, l, h]) => b + (t - b) / (1 + Math.pow(10, (x - l) * h)),
    guess: (pts) => {
      const g = sigmoidGuess(pts);
      return [g.bottom, g.top, g.mid, g.rising ? -1 : 1];
    },
    extraStarts: slopeStarts(3),
    derived: [{ name: "IC50", param: "LogIC50", fn: pow10 }],
  },
  {
    id: "log_agonist_3pl",
    name: "log(agonist) vs. response, standard slope (three parameters)",
    group: "Dose-response",
    description: "Like the four-parameter curve, with the Hill slope fixed at 1. Use with few concentrations.",
    equation: "Y = Bottom + (Top − Bottom) / (1 + 10^(LogEC50 − X))",
    params: ["Bottom", "Top", "LogEC50"],
    xIsLog: true,
    f: (x, [b, t, l]) => b + (t - b) / (1 + Math.pow(10, l - x)),
    guess: (pts) => {
      const g = sigmoidGuess(pts);
      return g.rising ? [g.bottom, g.top, g.mid] : [g.top, g.bottom, g.mid];
    },
    derived: [{ name: "EC50", param: "LogEC50", fn: pow10 }],
  },
  {
    id: "log_inhibitor_3pl",
    name: "log(inhibitor) vs. response, standard slope (three parameters)",
    group: "Dose-response",
    description: "Falling curve with the Hill slope fixed at −1. Use with few concentrations.",
    equation: "Y = Bottom + (Top − Bottom) / (1 + 10^(X − LogIC50))",
    params: ["Bottom", "Top", "LogIC50"],
    xIsLog: true,
    f: (x, [b, t, l]) => b + (t - b) / (1 + Math.pow(10, x - l)),
    guess: (pts) => {
      const g = sigmoidGuess(pts);
      return g.rising ? [g.top, g.bottom, g.mid] : [g.bottom, g.top, g.mid];
    },
    derived: [{ name: "IC50", param: "LogIC50", fn: pow10 }],
  },
  {
    id: "log_agonist_normalized",
    name: "log(agonist) vs. normalized response, variable slope",
    group: "Dose-response",
    description: "For data already normalized to run from 0 to 100. Bottom and Top are fixed at 0 and 100.",
    equation: "Y = 100 / (1 + 10^((LogEC50 − X) × HillSlope))",
    params: ["LogEC50", "HillSlope"],
    xIsLog: true,
    f: (x, [l, h]) => 100 / (1 + Math.pow(10, (l - x) * h)),
    guess: (pts) => {
      const { sorted } = ends(pts);
      return [crossing(sorted, 50), 1];
    },
    extraStarts: slopeStarts(1),
    derived: [{ name: "EC50", param: "LogEC50", fn: pow10 }],
  },
  {
    id: "log_inhibitor_normalized",
    name: "log(inhibitor) vs. normalized response, variable slope",
    group: "Dose-response",
    description: "For data normalized to run from 100 down to 0. Bottom and Top are fixed at 0 and 100.",
    equation: "Y = 100 / (1 + 10^((X − LogIC50) × HillSlope))",
    params: ["LogIC50", "HillSlope"],
    xIsLog: true,
    f: (x, [l, h]) => 100 / (1 + Math.pow(10, (x - l) * h)),
    guess: (pts) => {
      const { sorted } = ends(pts);
      return [crossing(sorted, 50), 1];
    },
    extraStarts: slopeStarts(1),
    derived: [{ name: "IC50", param: "LogIC50", fn: pow10 }],
  },
  {
    id: "log_agonist_5pl",
    name: "Asymmetric sigmoidal (five parameters)",
    group: "Dose-response",
    description: "Four-parameter curve plus an asymmetry factor S (S = 1 is symmetric). Needs many concentrations.",
    equation: "Y = Bottom + (Top − Bottom) / (1 + 10^((LogXb − X) × HillSlope))^S, LogXb = LogEC50 + (1/HillSlope) × log10(2^(1/S) − 1)",
    params: ["Bottom", "Top", "LogEC50", "HillSlope", "S"],
    xIsLog: true,
    f: (x, [b, t, l, h, s]) => {
      const logXb = l + (1 / h) * Math.log10(Math.pow(2, 1 / s) - 1);
      return b + (t - b) / Math.pow(1 + Math.pow(10, (logXb - x) * h), s);
    },
    guess: (pts) => {
      const g = sigmoidGuess(pts);
      return [g.bottom, g.top, g.mid, g.rising ? 1 : -1, 1];
    },
    extraStarts: (g) => [0.5, 2].map((s) => [g[0], g[1], g[2], g[3], s]),
    derived: [{ name: "EC50", param: "LogEC50", fn: pow10 }],
  },
  {
    id: "agonist_4pl",
    name: "[Agonist] vs. response, variable slope (X is concentration)",
    group: "Dose-response",
    description: "Sigmoidal fit when X is the concentration itself, not its logarithm.",
    equation: "Y = Bottom + (Top − Bottom) × X^HillSlope / (EC50^HillSlope + X^HillSlope)",
    params: ["Bottom", "Top", "EC50", "HillSlope"],
    f: (x, [b, t, e, h]) => b + ((t - b) * Math.pow(x, h)) / (Math.pow(e, h) + Math.pow(x, h)),
    guess: (pts) => {
      const g = sigmoidGuess(pts);
      const pos = pts.filter((p) => p.x > 0);
      const { sorted } = ends(pos.length ? pos : pts);
      const mid = crossing(sorted, (g.bottom + g.top) / 2);
      return g.rising ? [g.bottom, g.top, Math.max(mid, 1e-12), 1] : [g.top, g.bottom, Math.max(mid, 1e-12), 1];
    },
  },
  {
    id: "michaelis_menten",
    name: "Michaelis-Menten",
    group: "Enzyme kinetics",
    description: "Enzyme velocity against substrate concentration. Reports Vmax and Km.",
    equation: "Y = Vmax × X / (Km + X)",
    params: ["Vmax", "Km"],
    f: (x, [v, k]) => (v * x) / (k + x),
    guess: (pts) => {
      const top = Math.max(...pts.map((p) => p.y));
      const { sorted } = ends(pts);
      return [top, Math.max(crossing(sorted, top / 2), 1e-12)];
    },
  },
  {
    id: "substrate_inhibition",
    name: "Substrate inhibition",
    group: "Enzyme kinetics",
    description: "Velocity rises, then falls at high substrate. Reports Vmax, Km and Ki.",
    equation: "Y = Vmax × X / (Km + X × (1 + X / Ki))",
    params: ["Vmax", "Km", "Ki"],
    f: (x, [v, k, ki]) => (v * x) / (k + x * (1 + x / ki)),
    guess: (pts) => {
      const top = Math.max(...pts.map((p) => p.y));
      const xs = pts.map((p) => p.x);
      const xMax = Math.max(...xs);
      const { sorted } = ends(pts);
      return [top * 1.5, Math.max(crossing(sorted, top / 2), 1e-12), xMax];
    },
  },
  {
    id: "one_site_specific",
    name: "One site, specific binding",
    group: "Binding",
    description: "Saturation binding after subtracting nonspecific binding. Reports Bmax and Kd.",
    equation: "Y = Bmax × X / (Kd + X)",
    params: ["Bmax", "Kd"],
    f: (x, [b, k]) => (b * x) / (k + x),
    guess: (pts) => {
      const top = Math.max(...pts.map((p) => p.y));
      const { sorted } = ends(pts);
      return [top, Math.max(crossing(sorted, top / 2), 1e-12)];
    },
  },
  {
    id: "one_site_total",
    name: "One site, total binding",
    group: "Binding",
    description: "Total binding: a saturable site plus a straight line of nonspecific binding.",
    equation: "Y = Bmax × X / (Kd + X) + NS × X + Background",
    params: ["Bmax", "Kd", "NS", "Background"],
    f: (x, [b, k, ns, bg]) => (b * x) / (k + x) + ns * x + bg,
    guess: (pts) => {
      const s = sortedByX(pts);
      const last = s.slice(-Math.max(2, Math.floor(s.length / 3)));
      const dx = last[last.length - 1].x - last[0].x;
      const ns = dx > 0 ? (last[last.length - 1].y - last[0].y) / dx : 0;
      const top = Math.max(...pts.map((p) => p.y)) - ns * s[s.length - 1].x;
      return [Math.max(top, 1e-12), Math.max(crossing(s, top / 2), 1e-12), Math.max(ns, 0), Math.min(...pts.map((p) => p.y))];
    },
  },
  {
    id: "one_phase_decay",
    name: "One-phase decay",
    group: "Exponential",
    description: "Falls exponentially from Y0 to a plateau. Reports the rate constant K and the half-life.",
    equation: "Y = (Y0 − Plateau) × exp(−K × X) + Plateau",
    params: ["Y0", "Plateau", "K"],
    f: (x, [y0, pl, k]) => (y0 - pl) * Math.exp(-k * x) + pl,
    guess: (pts) => {
      const { low, high } = ends(pts);
      return [low, high, rateGuess(pts)];
    },
    extraStarts: (g) => [0.2, 5].map((m) => [g[0], g[1], g[2] * m]),
    derived: [{ name: "Half-life", param: "K", fn: (k) => LN2 / k }],
  },
  {
    id: "two_phase_decay",
    name: "Two-phase decay",
    group: "Exponential",
    description: "Sum of a fast and a slow exponential decay toward a plateau.",
    equation: "Y = Plateau + SpanFast × exp(−KFast × X) + SpanSlow × exp(−KSlow × X)",
    params: ["Plateau", "SpanFast", "KFast", "SpanSlow", "KSlow"],
    f: (x, [pl, sf, kf, ss, ks]) => pl + sf * Math.exp(-kf * x) + ss * Math.exp(-ks * x),
    guess: (pts) => {
      const { low, high } = ends(pts);
      const k = rateGuess(pts);
      const span = low - high;
      return [high, span / 2, k * 4, span / 2, k / 2];
    },
    derived: [
      { name: "Half-life (fast)", param: "KFast", fn: (k) => LN2 / k },
      { name: "Half-life (slow)", param: "KSlow", fn: (k) => LN2 / k },
    ],
  },
  {
    id: "one_phase_association",
    name: "One-phase association",
    group: "Exponential",
    description: "Rises exponentially from Y0 to a plateau, such as binding over time.",
    equation: "Y = Y0 + (Plateau − Y0) × (1 − exp(−K × X))",
    params: ["Y0", "Plateau", "K"],
    f: (x, [y0, pl, k]) => y0 + (pl - y0) * (1 - Math.exp(-k * x)),
    guess: (pts) => {
      const { low, high } = ends(pts);
      return [low, high, rateGuess(pts)];
    },
    extraStarts: (g) => [0.2, 5].map((m) => [g[0], g[1], g[2] * m]),
    derived: [{ name: "Half-time", param: "K", fn: (k) => LN2 / k }],
  },
  {
    id: "exponential_growth",
    name: "Exponential growth",
    group: "Growth",
    description: "Unlimited exponential growth from Y0. Reports the rate constant and doubling time.",
    equation: "Y = Y0 × exp(K × X)",
    params: ["Y0", "K"],
    f: (x, [y0, k]) => y0 * Math.exp(k * x),
    guess: (pts) => {
      const s = sortedByX(pts).filter((p) => p.y > 0);
      if (s.length < 2) return [pts[0]?.y ?? 1, 0.1];
      const a = s[0];
      const b = s[s.length - 1];
      const k = b.x > a.x ? Math.log(b.y / a.y) / (b.x - a.x) : 0.1;
      return [a.y * Math.exp(-k * a.x), k];
    },
    derived: [{ name: "Doubling time", param: "K", fn: (k) => LN2 / k }],
  },
  {
    id: "logistic_growth",
    name: "Logistic growth",
    group: "Growth",
    description: "Growth from Y0 that levels off at a maximum YM, such as cell or bacterial growth.",
    equation: "Y = YM × Y0 / ((YM − Y0) × exp(−K × X) + Y0)",
    params: ["Y0", "YM", "K"],
    f: (x, [y0, ym, k]) => (ym * y0) / ((ym - y0) * Math.exp(-k * x) + y0),
    guess: (pts) => {
      const { low } = ends(pts);
      const top = Math.max(...pts.map((p) => p.y));
      return [Math.max(low, top * 1e-3), top, rateGuess(pts) * 2];
    },
    extraStarts: (g) => [0.3, 3].map((m) => [g[0], g[1], g[2] * m]),
  },
  {
    id: "gaussian",
    name: "Gaussian (bell-shaped) peak",
    group: "Other",
    description: "A symmetrical peak. Reports its amplitude, centre and SD (width).",
    equation: "Y = Amplitude × exp(−0.5 × ((X − Mean) / SD)²)",
    params: ["Amplitude", "Mean", "SD"],
    f: (x, [a, m, sd]) => a * Math.exp(-0.5 * ((x - m) / sd) ** 2),
    guess: (pts) => {
      const top = pts.reduce((best, p) => (p.y > best.y ? p : best), pts[0]);
      const xs = pts.map((p) => p.x);
      return [top.y, top.x, (Math.max(...xs) - Math.min(...xs)) / 6 || 1];
    },
  },
  {
    id: "quadratic",
    name: "Second-order polynomial (quadratic)",
    group: "Other",
    description: "Y = B0 + B1·X + B2·X².",
    equation: "Y = B0 + B1 × X + B2 × X²",
    params: ["B0", "B1", "B2"],
    f: (x, [b0, b1, b2]) => b0 + b1 * x + b2 * x * x,
    guess: (pts) => [mean(pts.map((p) => p.y)), 0, 0],
  },
];

export function curveModel(id: string | undefined): CurveModel {
  return CURVE_MODELS.find((m) => m.id === id) ?? CURVE_MODELS[0];
}
