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
