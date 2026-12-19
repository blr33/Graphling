// Probability distributions used by the statistical tests.
// Everything here is plain double-precision math with no dependencies, so the same
// code runs in the app, in tests and in any future command-line tool.

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];

/** Natural logarithm of the gamma function. */
export function lgamma(x: number): number {
  if (x < 0.5) {
    // Reflection formula.
    return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  }
  x -= 1;
  let a = LANCZOS[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularized lower incomplete gamma function P(a, x). */
export function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let sum = 1 / a;
    let term = sum;
    for (let n = 1; n < 1000; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-16) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  return 1 - gammaQcf(a, x);
}

/** Regularized upper incomplete gamma function Q(a, x) = 1 - P(a, x). */
export function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) return 1 - gammaP(a, x);
  return gammaQcf(a, x);
}

function gammaQcf(a: number, x: number): number {
  // Lentz's continued fraction.
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}

/** Complementary error function, accurate to about 1e-15. */
export function erfc(x: number): number {
  if (x < 0) return 2 - erfc(-x);
  return gammaQ(0.5, x * x);
}

/** Standard normal cumulative distribution function. */
export function normCdf(z: number): number {
  return 0.5 * erfc(-z / Math.SQRT2);
}

/** Standard normal upper tail, P(Z > z). */
export function normSf(z: number): number {
  return 0.5 * erfc(z / Math.SQRT2);
}

/** Standard normal density. */
export function normPdf(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

/** Inverse of the standard normal CDF (Acklam's algorithm, refined by one Newton step). */
export function normInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let x: number;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - pl) {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const e = normCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

/** Regularized incomplete beta function I_x(a, b). */
export function betaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const lnFront = lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x);
  if (x < (a + 1) / (a + b + 2)) {
    return (Math.exp(lnFront) * betaCf(x, a, b)) / a;
  }
  return 1 - (Math.exp(lnFront) * betaCf(1 - x, b, a)) / b;
}

function betaCf(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m < 10000; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return h;
}

/** Two-sided P value for a t statistic with df degrees of freedom. */
export function tTwoSidedP(t: number, df: number): number {
  if (!Number.isFinite(t)) return 0;
  return betaInc(df / (df + t * t), df / 2, 0.5);
}

/** Student t cumulative distribution function. */
export function tCdf(t: number, df: number): number {
  const tail = 0.5 * betaInc(df / (df + t * t), df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}

/** Inverse of the Student t CDF, found by bisection then Newton refinement. */
export function tInv(p: number, df: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p === 0.5) return 0;
  let lo = -1;
  let hi = 1;
  while (tCdf(lo, df) > p) lo *= 2;
  while (tCdf(hi, df) < p) hi *= 2;
  for (let i = 0; i < 200; i++) {
    const mid = 0.5 * (lo + hi);
    if (tCdf(mid, df) < p) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-13 * Math.max(1, Math.abs(mid))) break;
  }
  return 0.5 * (lo + hi);
}

/** Upper-tail P value of the F distribution. */
export function fSf(f: number, d1: number, d2: number): number {
  if (f <= 0) return 1;
  return betaInc(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);
}

// ---------------------------------------------------------------------------
// Numerical integration helpers for the multiple-comparison distributions.

// 16-point Gauss–Legendre nodes and weights on [-1, 1].
const GL_X = [
  -0.9894009349916499, -0.9445750230732326, -0.8656312023878318, -0.755404408355003, -0.6178762444026438,
  -0.4580167776572274, -0.2816035507792589, -0.0950125098376374, 0.0950125098376374, 0.2816035507792589,
  0.4580167776572274, 0.6178762444026438, 0.755404408355003, 0.8656312023878318, 0.9445750230732326,
  0.9894009349916499,
];
const GL_W = [
  0.0271524594117541, 0.0622535239386479, 0.0951585116824928, 0.1246289712555339, 0.1495959888165767,
  0.1691565193950025, 0.1826034150449236, 0.1894506104550685, 0.1894506104550685, 0.1826034150449236,
  0.1691565193950025, 0.1495959888165767, 0.1246289712555339, 0.0951585116824928, 0.0622535239386479,
  0.0271524594117541,
];

/** Composite Gauss–Legendre integration of f over [a, b] using the given number of panels. */
export function integrate(f: (x: number) => number, a: number, b: number, panels: number): number {
  const h = (b - a) / panels;
  let total = 0;
  for (let p = 0; p < panels; p++) {
    const mid = a + (p + 0.5) * h;
    let s = 0;
    for (let i = 0; i < 16; i++) s += GL_W[i] * f(mid + 0.5 * h * GL_X[i]);
    total += 0.5 * h * s;
  }
  return total;
}

/**
 * Density of s = sqrt(chi-square(df) / df), the scaled estimate of the standard deviation.
 * Returned as a function plus the interval that holds essentially all of its mass.
 */
function sDensity(df: number): { f: (s: number) => number; lo: number; hi: number } {
  const logC = (df / 2) * Math.log(df) - lgamma(df / 2) - (df / 2 - 1) * Math.log(2);
  const f = (s: number) => (s <= 0 ? 0 : Math.exp(logC + (df - 1) * Math.log(s) - (df * s * s) / 2));
  // Bounds from the chi-square tails, made generous.
  const sd = 1 / Math.sqrt(2 * df);
  const lo = Math.max(0, 1 - 12 * sd);
  const hi = df < 5 ? 1 + 40 * sd + 10 : 1 + 14 * sd;
  return { f, lo, hi };
}

// Fixed quadrature nodes for the inner integral over z, with the normal density and CDF
// precomputed once, because the studentized range integral evaluates them many times.
const Z_PANELS = 32;
const Z_LO = -8.5;
const Z_HI = 8.5;
const zNodes: number[] = [];
const zWeights: number[] = [];
(() => {
  const h = (Z_HI - Z_LO) / Z_PANELS;
  for (let p = 0; p < Z_PANELS; p++) {
    const mid = Z_LO + (p + 0.5) * h;
    for (let i = 0; i < 16; i++) {
      zNodes.push(mid + 0.5 * h * GL_X[i]);
      zWeights.push(0.5 * h * GL_W[i]);
    }
  }
})();
const zPdf = zNodes.map(normPdf);
const zCdf = zNodes.map(normCdf);

/**
 * CDF of the range of k independent standard normals at w (no variance estimate).
 */
function normalRangeCdf(w: number, k: number): number {
  if (w <= 0) return 0;
  let total = 0;
  for (let i = 0; i < zNodes.length; i++) {
    const d = zCdf[i] - normCdf(zNodes[i] - w);
    if (d > 0) total += zWeights[i] * zPdf[i] * Math.pow(d, k - 1);
  }
  return Math.min(1, k * total);
}

/**
 * Upper-tail P value of the studentized range distribution: P(Q > q) for k groups
 * and df error degrees of freedom. Used by Tukey's multiple comparisons test.
 */
export function ptukeySf(q: number, k: number, df: number): number {
  if (q <= 0) return 1;
  if (!Number.isFinite(df) || df > 5000) return 1 - normalRangeCdf(q, k);
  const { f, lo, hi } = sDensity(df);
  // Integrate the complement directly to keep precision for small P values.
  const integrand = (s: number) => f(s) * (1 - normalRangeCdf(q * s, k));
  const p = integrate(integrand, lo, hi, df < 5 ? 48 : 16);
  return Math.min(1, Math.max(0, p));
}

/**
 * Two-sided P value for Dunnett's test: the probability that the largest of the
 * |t| statistics for comparisons with the control exceeds c.
 * lambdas[i] = sqrt(n_i / (n_i + n_control)) for each treatment group.
 */
export function dunnettSf(c: number, lambdas: number[], df: number): number {
  if (c <= 0) return 1;
  const notExceed = (s: number) => {
    const cs = c * s;
    const inner = (z: number) => {
      let prod = 1;
      for (const l of lambdas) {
        const r = Math.sqrt(1 - l * l);
        prod *= normCdf((cs - l * z) / r) - normCdf((-cs - l * z) / r);
        if (prod === 0) break;
      }
      return normPdf(z) * prod;
    };
    return integrate(inner, -8.5, 8.5, 32);
  };
  if (!Number.isFinite(df) || df > 5000) return Math.max(0, 1 - notExceed(1));
  const { f, lo, hi } = sDensity(df);
  const p = integrate((s) => f(s) * (1 - notExceed(s)), lo, hi, df < 5 ? 80 : 40);
  return Math.min(1, Math.max(0, p));
}
