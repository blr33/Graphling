import { describe as group, expect, it } from "vitest";
import ref from "./reference.json";
import {
  describe,
  fSf,
  fourParamLogistic,
  linearRegression,
  mannWhitney,
  nonlinearFit,
  normCdf,
  oneWayAnova,
  pairedTTest,
  ptukeySf,
  tInv,
  tTwoSidedP,
  unpairedTTest,
} from "../src";

// Relative agreement for statistics and absolute agreement for P values.
const close = (actual: number, expected: number, rel = 1e-8) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(expected)));

group("distributions match SciPy", () => {
  it("normal CDF", () => ref.distributions.norm.forEach((c) => close(normCdf(c.z), c.p, 1e-12)));
  it("t P values", () => ref.distributions.t.forEach((c) => close(tTwoSidedP(c.t, c.df), c.p, 1e-10)));
  it("t inverse", () => ref.distributions.tinv.forEach((c) => close(tInv(c.p, c.df), c.x, 1e-9)));
  it("F P values", () => ref.distributions.f.forEach((c) => close(fSf(c.f, c.d1, c.d2), c.p, 1e-10)));
  it("studentized range P values", () =>
    ref.distributions.tukey.forEach((c) => close(ptukeySf(c.q, c.k, c.df), c.p, 2e-6)));
});

group("descriptive statistics", () => {
  it("mean, SD, SEM, quartiles and confidence interval", () => {
    for (const c of ref.descriptive) {
      const d = describe(c.data);
      close(d.mean, c.mean, 1e-12);
      close(d.sd, c.sd, 1e-12);
      close(d.sem, c.sem, 1e-12);
      close(d.median, c.median, 1e-12);
      close(d.q1, c.q1, 1e-12);
      close(d.q3, c.q3, 1e-12);
      close(d.ciLow, c.ciLow, 1e-9);
      close(d.ciHigh, c.ciHigh, 1e-9);
    }
  });
});

group("two-group comparisons", () => {
  it("unpaired t test", () => {
    for (const c of ref.unpaired) {
      const t = unpairedTTest(c.a, c.b);
      close(t.t, c.t, 1e-10);
      close(t.df, c.df, 1e-12);
      close(t.p, c.p, 1e-10);
      close(t.ciLow, c.ciLow, 1e-9);
      close(t.ciHigh, c.ciHigh, 1e-9);
    }
  });
  it("Welch's t test", () => {
    for (const c of ref.welch) {
      const t = unpairedTTest(c.a, c.b, true);
      close(t.t, c.t, 1e-10);
      close(t.df, c.df, 1e-10);
      close(t.p, c.p, 1e-10);
      close(t.ciLow, c.ciLow, 1e-9);
      close(t.ciHigh, c.ciHigh, 1e-9);
    }
  });
  it("paired t test", () => {
    for (const c of ref.paired) {
      const t = pairedTTest(c.a, c.b);
      close(t.t, c.t, 1e-10);
      close(t.p, c.p, 1e-10);
      close(t.ciLow, c.ciLow, 1e-9);
      close(t.ciHigh, c.ciHigh, 1e-9);
    }
  });
  it("Mann-Whitney test", () => {
    for (const c of ref.mannwhitney) {
      const m = mannWhitney(c.a, c.b);
      expect(m.method === "exact" ? "exact" : "asymptotic").toBe(c.method);
      close(m.u, c.u, 1e-12);
      close(m.p, c.p, 1e-10);
    }
  });
});

group("one-way ANOVA and multiple comparisons", () => {
  it("F and P", () => {
    for (const c of ref.anova) {
      const a = oneWayAnova(c.groups);
      close(a.f, c.f, 1e-10);
      close(a.p, c.p, 1e-10);
    }
  });
  it("Tukey adjusted P values", () => {
    for (const c of ref.anova) {
      const a = oneWayAnova(c.groups, { posthoc: "Tukey" });
      c.tukey.forEach((e, i) => close(a.comparisons[i].p, e.p, 2e-6));
    }
  });
  it("Dunnett adjusted P values", () => {
    // SciPy estimates Dunnett P values by randomized integration, accurate to roughly 1e-4.
    for (const c of ref.anova) {
      const a = oneWayAnova(c.groups, { posthoc: "Dunnett", control: 0 });
      c.dunnett.forEach((e, i) => {
        close(a.comparisons[i].statistic, e.t, 1e-10);
        close(a.comparisons[i].p, e.p, 5e-4);
      });
    }
  });
});

group("regression", () => {
  it("linear regression", () => {
    for (const c of ref.linear) {
      const fit = linearRegression(c.x.map((x, i) => ({ x, y: c.y[i] })));
      close(fit.slope, c.slope, 1e-10);
      close(fit.intercept, c.intercept, 1e-10);
      close(fit.slopeSE, c.slopeSE, 1e-10);
      close(fit.interceptSE, c.interceptSE, 1e-10);
      close(fit.rSquared, c.r2, 1e-10);
      close(fit.p, c.p, 1e-10);
    }
  });
  it("four-parameter dose-response fit", () => {
    for (const c of ref.fourpl) {
      const fit = nonlinearFit(fourParamLogistic, c.x.map((x, i) => ({ x, y: c.y[i] })));
      expect(fit.converged).toBe(true);
      fit.values.forEach((v, i) => close(v, c.values[i], 1e-5));
      fit.se.forEach((v, i) => close(v, c.se[i], 1e-3));
    }
  });
});
