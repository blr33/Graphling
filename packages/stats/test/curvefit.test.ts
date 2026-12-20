import { describe, expect, it } from "vitest";
import ref from "./curvefit-reference.json";
import { compareFits, compareShared, curveModel, fitCurve, fitGlobal, type Weighting } from "../src";

const close = (actual: number, expected: number, rel: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(expected)));

describe("curve fits match SciPy", () => {
  for (const c of ref.single) {
    const label = `${c.model}${c.weighting === "none" ? "" : ` weighted ${c.weighting}`}`;
    const pts = c.x.map((x, i) => ({ x, y: c.y[i] }));
    const fit = fitCurve(curveModel(c.model), pts, { weighting: c.weighting as Weighting });

    it(`${label}: best-fit values, SE, sum of squares and AICc`, () => {
      expect(fit.modelId).toBe(c.model);
      c.values.forEach((v, i) => close(fit.values[i], v, 1e-5));
      c.se.forEach((v, i) => close(fit.params[i].se, v, 1e-3));
      close(fit.ss, c.ss, 1e-7);
      expect(fit.df).toBe(c.df);
      close(fit.aicc, c.aicc, 1e-6);
    });

    it(`${label}: profile-likelihood intervals`, () => {
      c.profile.forEach(([lo, hi], i) => {
        if (lo === null) expect(fit.params[i].ci[0]).toBe(-Infinity);
        else close(fit.params[i].ci[0], lo, 1e-4);
        if (hi === null) expect(fit.params[i].ci[1]).toBe(Infinity);
        else close(fit.params[i].ci[1], hi, 1e-4);
      });
    });
  }
});

describe("global fits and comparisons", () => {
  const g = ref.global;
  const sets = g.sets.map((ys) => g.x.map((x, i) => ({ x, y: ys[i] })));
  const model = curveModel("log_agonist_4pl");

  it("shares the Hill slope across data sets", () => {
    const fit = fitGlobal(model, sets, ["HillSlope"]);
    fit.fits.forEach((f, d) => f.values.forEach((v, i) => close(v, g.sharedHill.values[d][i], 1e-5)));
    close(fit.ss, g.sharedHill.ss, 1e-7);
    expect(fit.df).toBe(g.sharedHill.df);
    close(fit.fits[0].params[3].se, g.sharedHill.se_shared[0], 1e-3);
    close(fit.aicc, g.sharedHill.aicc, 1e-6);
  });

  it("extra-sum-of-squares F test for a shared LogEC50", () => {
    const a = fitGlobal(model, sets, ["HillSlope", "LogEC50"]);
    const b = fitGlobal(model, sets, ["HillSlope"]);
    close(a.ss, g.sharedHillAndEC50.ss, 1e-7);
    const c = compareFits(a, b);
    close(c.f, g.f, 1e-5);
    expect(Math.abs(c.p - g.p)).toBeLessThan(1e-18 + g.p * 1e-4);
  });

  it("compareShared runs both fits", () => {
    const r = compareShared(model, sets, ["LogEC50"]);
    expect(r.comparison.dfn).toBe(2);
    expect(r.comparison.p).toBeLessThan(0.001);
  });
});

describe("fixed parameters and edge cases", () => {
  const pts = ref.single[0].x.map((x, i) => ({ x, y: ref.single[0].y[i] }));

  it("holds a fixed parameter at its value and fits the rest", () => {
    const fit = fitCurve(curveModel("log_agonist_4pl"), pts, { fixed: { Bottom: 0 } });
    expect(fit.values[0]).toBe(0);
    expect(fit.params[0].fixed).toBe(true);
    expect(fit.df).toBe(pts.length - 3);
  });

  it("reports EC50 with interval from the LogEC50 limits", () => {
    const fit = fitCurve(curveModel("log_agonist_4pl"), pts);
    const ec50 = fit.derived.find((d) => d.name === "EC50")!;
    close(ec50.value, 10 ** fit.values[2], 1e-12);
    close(ec50.ci[0], 10 ** fit.params[2].ci[0], 1e-12);
  });

  it("gives an unbounded interval when the data never reach the top plateau", () => {
    // Only the lower part of the curve is measured, so Top is not determined from above.
    const f = curveModel("log_agonist_4pl").f;
    const part = [-9, -8.5, -8, -7.5, -7, -6.8].flatMap((x, i) => [
      { x, y: f(x, [0, 100, -6, 1]) + (i % 2 ? 0.4 : -0.4) },
      { x, y: f(x, [0, 100, -6, 1]) + (i % 2 ? -0.3 : 0.3) },
    ]);
    const fit = fitCurve(curveModel("log_agonist_4pl"), part, { fixed: { HillSlope: 1 } });
    expect(fit.params[1].ci[1]).toBe(Infinity);
  });

  it("refuses too few points", () => {
    expect(() => fitCurve(curveModel("log_agonist_4pl"), pts.slice(0, 4))).toThrow(/more than 4 points/);
  });
});
