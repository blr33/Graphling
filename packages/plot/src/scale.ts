export interface Scale {
  min: number;
  max: number;
  log: boolean;
  ticks: number[];
  /** Short unlabelled ticks between the main ones. */
  minor?: number[];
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

/** Axis scales that are logarithmic. "ln" is the natural logarithm. */
export type LogScaleName = "log10" | "log2" | "ln";
export type ScaleName = "linear" | LogScaleName;

/** How tick labels on a log axis are written: 100, 10 to the power 2, or just the exponent 2. */
export type TickFormat = "auto" | "number" | "power" | "exponent";

const LOG_BASES: Record<LogScaleName, { base: number; symbol: string; log: (v: number) => number; plainFrom: number; plainTo: number }> = {
  // Outside plainFrom..plainTo (exponents), automatic labels switch from plain numbers to powers.
  log10: { base: 10, symbol: "10", log: Math.log10, plainFrom: -2, plainTo: 4 },
  log2: { base: 2, symbol: "2", log: Math.log2, plainFrom: -4, plainTo: 10 },
  ln: { base: Math.E, symbol: "e", log: Math.log, plainFrom: 1, plainTo: 0 },
};

export interface LogScaleOptions {
  scale?: LogScaleName;
  tickFormat?: TickFormat;
  /** Short unlabelled ticks at 2 to 9 times each power of ten (log 10 only). */
  minorTicks?: boolean;
  /** Bars are drawn from the bottom of the axis: keep the smallest one from having no height. */
  bars?: boolean;
}

/**
 * A logarithmic axis. An automatic range runs between whole powers of the base. `dataMin` should
 * be the smallest value above zero, because zero and negative values have no logarithm.
 */
export function logScale(dataMin: number, dataMax: number, fixedMin: number | null, fixedMax: number | null, opts: LogScaleOptions = {}): Scale {
  const { base, symbol, log, plainFrom, plainTo } = LOG_BASES[opts.scale ?? "log10"];
  const pow = (e: number) => Math.pow(base, e);
  const loData = dataMin > 0 && Number.isFinite(dataMin) ? dataMin : 1;
  const hiData = dataMax > 0 && Number.isFinite(dataMax) ? dataMax : loData * base;
  let e0 = Math.floor(log(loData) + 1e-9);
  if (opts.bars && log(loData) - e0 < 0.1) e0 -= 1;
  const lo = fixedMin && fixedMin > 0 ? fixedMin : pow(e0);
  const hi = fixedMax && fixedMax > 0 ? fixedMax : pow(Math.ceil(log(hiData) - 1e-9));
  const max = hi > lo ? hi : lo * base;
  const l0 = log(lo);
  const l1 = log(max);

  // One tick per power, or every 2nd, 3rd, 5th... power when the range is wide.
  const first = Math.ceil(l0 - 1e-9);
  const last = Math.floor(l1 + 1e-9);
  const every = [1, 2, 3, 5, 10, 20, 50, 100, 200, 500].find((s) => (last - first) / s <= 10) ?? 1000;
  const exps: number[] = [];
  for (let e = Math.ceil(first / every) * every; e <= last; e += every) exps.push(e);
  let ticks = exps.map(pow);
  // A typed range can hold fewer than two powers: label values in between so the axis can be read.
  if (ticks.length < 2) {
    const between = opts.scale === "log2" || opts.scale === "ln" ? [] : [first - 1, first].flatMap((e) => [1, 2, 5].map((m) => m * pow(e))).filter((v) => v >= lo * (1 - 1e-9) && v <= max * (1 + 1e-9));
    ticks = between.length >= 2 ? between : linearScale(lo, max, lo, max, false).ticks.filter((v) => v > 0);
  }

  const minor: number[] = [];
  if (opts.minorTicks && base === 10 && every === 1) {
    for (let e = Math.floor(l0); e <= last; e++)
      for (let m = 2; m <= 9; m++) {
        const v = m * pow(e);
        if (v >= lo * (1 - 1e-9) && v <= max * (1 + 1e-9) && !ticks.some((t) => Math.abs(t / v - 1) < 1e-9)) minor.push(v);
      }
  }

  const isPower = (v: number) => Math.abs(log(v) - Math.round(log(v))) < 1e-6;
  const plain = exps.length < 2 || (exps[0] >= plainFrom && exps[exps.length - 1] <= plainTo);
  const mode = opts.tickFormat && opts.tickFormat !== "auto" ? opts.tickFormat : plain ? "number" : "power";
  return {
    min: lo,
    max,
    log: true,
    ticks,
    minor,
    // Zero and negative values sit infinitely far below the axis.
    norm: (v) => (v > 0 ? (log(v) - l0) / (l1 - l0) : -Infinity),
    value: (t) => pow(l0 + t * (l1 - l0)),
    format: (v) => {
      if (mode === "exponent") return String(Number(log(v).toFixed(2)));
      if (mode === "power" && isPower(v)) return `${symbol}^${Math.round(log(v))}`;
      // Whole numbers in full (1024, not 1020); fractions to 4 significant figures.
      return String(v >= 1000 ? Math.round(v) : Number(v.toPrecision(4)));
    },
  };
}

/** Splits a tick label such as "10^-3" into its base and exponent; null for a plain label. */
export function splitPower(label: string): { base: string; exp: string } | null {
  const m = /^(10|2|e)\^(-?\d+)$/.exec(label);
  return m ? { base: m[1], exp: m[2] } : null;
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
export const GAP_FRACTION = 0.1;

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
