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

export function linearScale(dataMin: number, dataMax: number, fixedMin: number | null, fixedMax: number | null, includeZero: boolean, interval?: number | null): Scale {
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
  const tickStep = interval && interval > 0 && (max - min) / interval <= 200 ? interval : niceStep(max - min);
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
