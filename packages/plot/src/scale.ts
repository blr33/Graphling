export interface Scale {
  min: number;
  max: number;
  log: boolean;
  ticks: number[];
  /** Maps a data value to a position between 0 and 1. */
  norm: (v: number) => number;
  /** Inverse of norm. */
  value: (t: number) => number;
  format: (v: number) => string;
}

/** A "nice" tick step (1, 2 or 5 times a power of ten) for a range. */
export function niceStep(range: number, target = 5): number {
  if (!(range > 0)) return 1;
  const raw = range / target;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  const m = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
  return m * pow;
}

function decimalsFor(step: number): number {
  if (step >= 1) return 0;
  return Math.min(10, Math.ceil(-Math.log10(step) - 1e-9));
}

export function linearScale(dataMin: number, dataMax: number, fixedMin: number | null, fixedMax: number | null, includeZero: boolean, interval?: number | null, tickTarget = 5): Scale {
  let lo = Number.isFinite(dataMin) ? dataMin : 0;
  let hi = Number.isFinite(dataMax) ? dataMax : 1;
  if (includeZero) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  if (lo === hi) {
    hi = lo + (lo === 0 ? 1 : Math.abs(lo) * 0.5);
    if (!includeZero) lo -= Math.abs(lo) * 0.5 || 1;
  }
  const step = niceStep((fixedMax ?? hi) - (fixedMin ?? lo));
  const min = fixedMin ?? Math.floor(lo / step + 1e-9) * step;
  const max = fixedMax ?? Math.ceil(hi / step - 1e-9) * step;
  // A typed interval is used unless it would draw an unreadable number of ticks.
  const tickStep = interval && interval > 0 && (max - min) / interval <= 200 ? interval : niceStep(max - min, tickTarget);
  const ticks: number[] = [];
  const first = Math.ceil(min / tickStep - 1e-9) * tickStep;
  for (let v = first; v <= max + tickStep * 1e-9; v += tickStep) ticks.push(Math.abs(v) < tickStep * 1e-9 ? 0 : v);
  const dec = decimalsFor(tickStep);
  return {
    min,
    max,
    log: false,
    ticks,
    norm: (v) => (v - min) / (max - min),
    value: (t) => min + t * (max - min),
    format: (v) => v.toFixed(dec),
  };
}

export function logScale(dataMin: number, dataMax: number, fixedMin: number | null, fixedMax: number | null): Scale {
  const lo = fixedMin && fixedMin > 0 ? fixedMin : Math.pow(10, Math.floor(Math.log10(dataMin > 0 ? dataMin : 1)));
  const hi = fixedMax && fixedMax > 0 ? fixedMax : Math.pow(10, Math.ceil(Math.log10(dataMax > 0 ? dataMax : 10)));
  const max = hi > lo ? hi : lo * 10;
  const l0 = Math.log10(lo);
  const l1 = Math.log10(max);
  const ticks: number[] = [];
  for (let e = Math.ceil(l0 - 1e-9); e <= Math.floor(l1 + 1e-9); e++) ticks.push(Math.pow(10, e));
  return {
    min: lo,
    max,
    log: true,
    ticks,
    norm: (v) => (Math.log10(v) - l0) / (l1 - l0),
    value: (t) => Math.pow(10, l0 + t * (l1 - l0)),
    format: (v) => {
      const e = Math.round(Math.log10(v));
      return e >= -2 && e <= 4 ? String(Number(v.toPrecision(3))) : `1e${e}`;
    },
  };
}

/** Where the break sits on a two-segment axis, as fractions of the axis length from the bottom. */
export interface ScaleBreak {
  from: number;
  to: number;
  /** Bottom and top of the empty band between the two segments, 0..1. */
  t0: number;
  t1: number;
}

/** Fraction of the axis length left empty between the two segments. */
export const GAP_FRACTION = 0.06;

/**
 * A linear axis in two segments: values up to `from` fill the lower part, values from `to`
 * fill the upper part, and values in between are not shown. `lowerShare` is the lower
 * segment's share of the axis length (0.1 to 0.9).
 */
export function brokenScale(dataMin: number, dataMax: number, fixedMin: number | null, fixedMax: number | null, includeZero: boolean, from: number, to: number, lowerShare: number, interval?: number | null): (Scale & { brk: ScaleBreak }) | null {
  if (!(Number.isFinite(from) && Number.isFinite(to) && to > from)) return null;
  const share = Math.min(0.9, Math.max(0.1, Number.isFinite(lowerShare) ? lowerShare : 0.5));
  // Each segment gets ticks in proportion to its length, so short segments are not crowded.
  const lower = linearScale(Math.min(dataMin, from), from, fixedMin, from, includeZero, interval, Math.max(2, Math.round(5 * share)));
  if (!(lower.min < from)) return null;
  const top = fixedMax ?? dataMax;
  if (!(top > to)) return null;
  const upper = linearScale(to, Math.max(top, to), to, fixedMax, false, interval, Math.max(2, Math.round(5 * (1 - share))));
  const t0 = share * (1 - GAP_FRACTION);
  const t1 = t0 + GAP_FRACTION;
  const norm = (v: number) => {
    if (v <= from) return lower.norm(v) * t0;
    if (v >= to) return t1 + upper.norm(v) * (1 - t1);
    // Inside the gap: values sit at the top of the lower segment.
    return t0;
  };
  const value = (t: number) => (t <= t0 ? lower.value(t / t0) : t >= t1 ? upper.value((t - t1) / (1 - t1)) : from);
  const ticks = [...lower.ticks.filter((v) => v <= from + 1e-9), ...upper.ticks.filter((v) => v >= to - 1e-9)];
  return {
    min: lower.min,
    max: upper.max,
    log: false,
    ticks,
    norm,
    value,
    format: (v) => (v <= from ? lower.format(v) : upper.format(v)),
    brk: { from, to, t0, t1 },
  };
}

/** Rounds to a "nice" number (1, 2 or 5 times a power of ten, or a multiple of one). */
function niceRound(v: number, up: boolean): number {
  if (!(v > 0)) return 0;
  const step = niceStep(v, 4);
  return (up ? Math.ceil(v / step) : Math.floor(v / step)) * step;
}

/**
 * Suggests where to break a Y axis from the largest value of each group: just above the
 * groups that are small, and just below the first group that is much larger.
 */
export function suggestGap(groupMaxima: number[]): { from: number; to: number } {
  const v = groupMaxima.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const top = v[v.length - 1] ?? 100;
  // The widest jump between neighbouring groups, as a ratio.
  let at = -1;
  let best = 1;
  for (let i = 0; i + 1 < v.length; i++) {
    const r = v[i + 1] / v[i];
    if (r > best) [best, at] = [r, i];
  }
  let from = at >= 0 && best >= 2 ? niceRound(v[at] * 1.15, true) : niceRound(top * 0.3, true);
  let to = at >= 0 && best >= 2 ? niceRound(v[at + 1] * 0.85, false) : niceRound(top * 0.6, false);
  if (!(to > from)) {
    from = niceRound(top * 0.3, true);
    to = niceRound(top * 0.6, false);
  }
  if (!(to > from)) [from, to] = [top * 0.3, top * 0.6];
  return { from, to };
}
