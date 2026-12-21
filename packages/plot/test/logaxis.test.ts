import { describe, expect, it } from "vitest";
import { hiddenByLog, logScale, newGraph, parseProject, renderGraph, type ColumnTable, type ScaleName, type XYTable } from "../src";

const col = (...groups: number[][]): ColumnTable => ({ id: "t", kind: "column", name: "g", columns: groups.map((values, i) => ({ id: `c${i}`, name: `G${i}`, values })) });
const xy = (x: number[], y: number[]): XYTable => ({ id: "t", kind: "xy", name: "g", xTitle: "x", x, replicates: 1, datasets: [{ id: "d", name: "D", values: [y] }] });
const labels = (s: ReturnType<typeof logScale>) => s.ticks.map(s.format);

describe("log scales", () => {
  it("log 2 runs between powers of two with a tick at each", () => {
    const s = logScale(1.5, 30, null, null, { scale: "log2" });
    expect(s.ticks).toEqual([1, 2, 4, 8, 16, 32]);
    expect(s.norm(1)).toBeCloseTo(0);
    expect(s.norm(8)).toBeCloseTo(3 / 5);
    expect(s.value(s.norm(5))).toBeCloseTo(5);
  });

  it("log 10 and ln place equal ratios at equal distances", () => {
    for (const scale of ["log10", "ln", "log2"] as const) {
      const s = logScale(1, 900, null, null, { scale });
      expect(s.norm(30) - s.norm(3)).toBeCloseTo(s.norm(300) - s.norm(30));
    }
  });

  it("writes labels as values, powers or exponents", () => {
    expect(labels(logScale(1, 1024, null, null, { scale: "log2", tickFormat: "number" })).at(-1)).toBe("1024");
    expect(labels(logScale(0.25, 4, null, null, { scale: "log2", tickFormat: "power" }))).toEqual(["2^-2", "2^-1", "2^0", "2^1", "2^2"]);
    expect(labels(logScale(0.25, 4, null, null, { scale: "log2", tickFormat: "exponent" }))).toEqual(["-2", "-1", "0", "1", "2"]);
    expect(labels(logScale(1e3, 1e6, null, null))).toEqual(["10^3", "10^4", "10^5", "10^6"]);
    expect(labels(logScale(1, 100, null, null))).toEqual(["1", "10", "100"]);
    expect(labels(logScale(1, 8, null, null, { scale: "ln" }))).toEqual(["e^0", "e^1", "e^2", "e^3"]);
  });

  it("thins ticks on wide ranges and still labels ranges shorter than one power", () => {
    expect(logScale(1, 2 ** 40, null, null, { scale: "log2" }).ticks.length).toBeLessThanOrEqual(11);
    expect(logScale(20, 80, 20, 80).ticks).toEqual([20, 50]);
    expect(logScale(5, 7, 5, 7, { scale: "log2" }).ticks.length).toBeGreaterThanOrEqual(2);
  });

  it("puts minor ticks at 2 to 9 on log 10 only", () => {
    expect(logScale(1, 10, null, null, { minorTicks: true }).minor).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect(logScale(1, 10, null, null, { scale: "log2", minorTicks: true }).minor).toEqual([]);
  });
});

describe("graphs on log axes", () => {
  const graph = (kind: "bar" | "box" | "violin" | "scatter" | "xy", scale: ScaleName) => {
    const g = newGraph("t", kind, "g");
    g.yAxis.scale = scale;
    return g;
  };

  it("never writes an invalid coordinate, even with zero and negative values", () => {
    const t = col([0, -3, 2, 5], [0.5, 40, 80, 1], [0, 0, 0]);
    for (const scale of ["log2", "log10", "ln"] as const) {
      for (const kind of ["bar", "box", "violin", "scatter"] as const) expect(renderGraph(graph(kind, scale), t).svg).not.toMatch(/NaN|Infinity/);
      const g = graph("xy", scale);
      g.xAxis.scale = scale;
      const table = xy([0, 1, 2, 4], [-1, 0, 3, 9]);
      const r = renderGraph(g, table, { fits: [{ datasetIndex: 0, f: (x) => x - 2 }] });
      expect(r.svg).not.toMatch(/NaN|Infinity/);
      expect(renderGraph(g, { ...table, replicates: 2, datasets: [{ id: "d", name: "D", values: [[1, 1, 1, 1], [9, 90, -1, 2]] }] }).svg).not.toMatch(/NaN|Infinity/);
    }
  });

  it("starts the axis at the smallest value above zero, so small values stay visible", () => {
    const r = renderGraph(graph("scatter", "log10"), col([0, 0.002, 5]));
    expect(r.layout.yAxis.min).toBeCloseTo(0.001);
  });

  it("gives a bar at exactly a power of the base some height", () => {
    const r = renderGraph(graph("bar", "log2"), col([1, 1, 1], [4, 4, 4]));
    expect(r.layout.yAxis.min).toBeCloseTo(0.5);
  });

  it("keeps significance brackets inside the graph", () => {
    const g = graph("bar", "log2");
    g.showBrackets = true;
    const r = renderGraph(g, col([1, 1.2, 0.9], [7, 8, 7.5], [6, 7, 8]), { brackets: [{ a: 0, b: 1, label: "**" }, { a: 0, b: 2, label: "**" }, { a: 1, b: 2, label: "ns" }, { a: 0, b: 2, label: "*" }] });
    const ys = [...r.svg.matchAll(/data-role="bracket"><path d="M[\d.-]+,[\d.-]+L[\d.-]+,([\d.-]+)/g)].map((m) => Number(m[1]));
    expect(ys.length).toBe(4);
    for (const y of ys) expect(y).toBeGreaterThanOrEqual(r.layout.plot.y);
  });

  it("counts the values a log axis cannot show", () => {
    expect(hiddenByLog(graph("scatter", "log2"), col([0, -1, 2]))).toEqual({ x: 0, y: 2 });
    expect(hiddenByLog(graph("scatter", "linear"), col([0, -1, 2]))).toEqual({ x: 0, y: 0 });
  });

  it("opens saved log 2 axes and replaces unknown scales with linear", () => {
    const g = graph("bar", "log2");
    const bad = { ...graph("bar", "log2"), id: "bad", yAxis: { ...g.yAxis, scale: "log7", tickFormat: "x" } };
    const p = parseProject(JSON.stringify({ format: "graphling-project", version: 1, name: "p", tables: [col([1])], analyses: [], graphs: [g, bad], layouts: [], sources: [] }));
    expect(p.graphs[0].yAxis.scale).toBe("log2");
    expect(p.graphs[1].yAxis.scale).toBe("linear");
    expect(p.graphs[1].yAxis.tickFormat).toBeUndefined();
  });
});
