import { describe, expect, it } from "vitest";
import { buildExample, heatSecond, newGraph, proposeRecipes, renderGraph, violinShape, type ColumnTable } from "../src";

const grid: ColumnTable = {
  id: "t",
  kind: "column",
  name: "g",
  rowNames: ["r1", "r2"],
  controlId: "a",
  columns: [
    { id: "a", name: "A", values: [10, 30] },
    { id: "b", name: "B", values: [30, 30] },
  ],
};

describe("heat maps", () => {
  it("computes the second line", () => {
    expect(heatSecond(grid, "pctRow", 0, 1)).toBeCloseTo(75);
    expect(heatSecond(grid, "pctCol", 0, 0)).toBeCloseTo(25);
    expect(heatSecond(grid, "pctTotal", 1, 1)).toBeCloseTo(30);
    expect(heatSecond(grid, "foldControl", 0, 1)).toBeCloseTo(3);
    expect(heatSecond(grid, "foldFirstRow", 1, 0)).toBeCloseTo(3);
    expect(heatSecond(grid, "none", 0, 0)).toBeNull();
  });
  it("draws one cell per value with row titles and a colour bar", () => {
    const g = newGraph("t", "heatmap", "g");
    g.heatmap = { ...g.heatmap!, second: "pctRow" };
    const svg = renderGraph(g, grid).svg;
    expect(svg.match(/data-role="cell"/g)).toHaveLength(4);
    expect(svg).toContain(">r2<");
    expect(svg).toContain(">75.0%<");
    expect(svg).toContain("linearGradient");
  });
  it("survives bad options from a file", () => {
    const g = newGraph("t", "heatmap", "g");
    g.heatmap = { ...g.heatmap!, decimals: 999, second: "bogus" as never };
    expect(() => renderGraph(g, grid)).not.toThrow();
  });
  it("ships an example", () => {
    const b = buildExample("heatmap-counts");
    expect(renderGraph(b.graphs[0], b.tables[0]).svg).toContain("%<");
  });
});

describe("violins", () => {
  it("outlines a density that peaks at 1", () => {
    const k = violinShape([1, 2, 2, 3, 3, 3, 4, 4, 5])!;
    expect(Math.max(...k.dens)).toBeCloseTo(1);
    expect(k.lo).toBeLessThan(1);
    expect(k.hi).toBeGreaterThan(5);
    expect(violinShape([1])).toBeNull();
  });
});

describe("heat map proposal", () => {
  it("offers a heat map for a samples-by-measurements file", () => {
    const text = "Sample,IL-6,TNF,IFNg\nWT,1,2,3\nKO,4,5,6\nHet,2,3,4\n";
    const props = proposeRecipes({ id: "s", name: "c.csv", text, importedAt: "" });
    const hm = props.find((p) => p.recipe.graphKind === "heatmap");
    expect(hm).toBeTruthy();
  });
});

describe("value labels, point colour and separator", () => {
  const t: ColumnTable = { id: "t", kind: "column", name: "t", controlId: "a", columns: [
    { id: "a", name: "Ctrl", values: [1, 2, 3] },
    { id: "b", name: "Drug", values: [4, 5, 6] },
  ] };
  const dupAttr = (svg: string) => (svg.match(/<[a-z]+\b[^>]*>/g) ?? []).some((tag) => {
    const names = [...tag.matchAll(/\s([a-zA-Z:-]+)=/g)].map((m) => m[1]);
    return new Set(names).size !== names.length;
  });
  it("prints each group's mean with the chosen decimals and angle", () => {
    const g = newGraph("t", "bar", "g");
    g.valueLabels = { show: true, decimals: 2, fontSize: 8, angle: 45 };
    const svg = renderGraph(g, t).svg;
    expect(svg).toContain(">2.00<");
    expect(svg).toContain(">5.00<");
    expect(svg).toContain("rotate(-45");
  });
  it("colours points separately from bars", () => {
    const g = newGraph("t", "bar", "g");
    g.series = { a: { pointColor: "#ff0000" } };
    expect(renderGraph(g, t).svg).toContain('fill="#ff0000"');
  });
  it("keeps the separator inside the axes and styles it", () => {
    const g = newGraph("t", "scatter", "g");
    g.controlSeparator = true;
    g.separator = { dash: "dotted", width: 1, color: "#123456", belowBrackets: false };
    const r = renderGraph(g, t);
    const sep = r.layout.separators![0];
    expect(sep.y1).toBeGreaterThanOrEqual(r.layout.plot.y);
    expect(sep.y2).toBeLessThanOrEqual(r.layout.plot.y + r.layout.plot.h);
    expect(r.svg).toContain('stroke="#123456"');
    expect(dupAttr(r.svg)).toBe(false);
  });
  it("never writes an attribute twice (exported SVG must be valid XML)", () => {
    for (const dash of ["solid", "dashed", "dotted"] as const) {
      const g = newGraph("t", "scatter", "g");
      g.controlSeparator = true;
      g.separator = { dash, width: null, color: "#000000", belowBrackets: true };
      g.yAxis.refLines = [{ id: "r", value: 2, dash, color: "#000000", width: 0.5 }];
      expect(dupAttr(renderGraph(g, t).svg)).toBe(false);
    }
  });
});
