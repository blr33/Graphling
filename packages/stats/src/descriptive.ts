import { tInv } from "./distributions";

export interface Descriptive {
  n: number;
  mean: number;
  sd: number;
  sem: number;
  median: number;
  q1: number;
  q3: number;
  min: number;
  max: number;
  ciLow: number;
  ciHigh: number;
  cv: number;
  sum: number;
}

/** Drops blanks (NaN, null, undefined) from a column of numbers. */
export function clean(values: ReadonlyArray<number | null | undefined>): number[] {
  const out: number[] = [];
  for (const v of values) if (typeof v === "number" && Number.isFinite(v)) out.push(v);
  return out;
}

export function mean(x: readonly number[]): number {
  let s = 0;
  for (const v of x) s += v;
  return s / x.length;
}

export function variance(x: readonly number[]): number {
  const m = mean(x);
  let s = 0;
  for (const v of x) s += (v - m) * (v - m);
  return s / (x.length - 1);
}

/**
 * Percentile using the (n + 1)p rule (Hyndman–Fan type 6), the method most
 * statistics programs for the life sciences use for quartiles.
 */
export function percentile(sorted: readonly number[], p: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (n === 1) return sorted[0];
  const h = (n + 1) * p;
  if (h <= 1) return sorted[0];
  if (h >= n) return sorted[n - 1];
  const lo = Math.floor(h);
  return sorted[lo - 1] + (h - lo) * (sorted[lo] - sorted[lo - 1]);
}

export function describe(values: ReadonlyArray<number | null | undefined>, confidence = 0.95): Descriptive {
  const x = clean(values);
  const n = x.length;
  const sorted = [...x].sort((a, b) => a - b);
  const m = n ? mean(x) : NaN;
  const sd = n > 1 ? Math.sqrt(variance(x)) : NaN;
  const sem = n > 1 ? sd / Math.sqrt(n) : NaN;
  const tc = n > 1 ? tInv(1 - (1 - confidence) / 2, n - 1) : NaN;
  let sum = 0;
  for (const v of x) sum += v;
  return {
    n,
    mean: m,
    sd,
    sem,
    median: percentile(sorted, 0.5),
    q1: percentile(sorted, 0.25),
    q3: percentile(sorted, 0.75),
    min: n ? sorted[0] : NaN,
    max: n ? sorted[n - 1] : NaN,
    ciLow: m - tc * sem,
    ciHigh: m + tc * sem,
    cv: sd / m,
    sum,
  };
}
