import { describe, expect, it } from "vitest";
import { brokenScale, newGraph, renderGraph, suggestGap, type ColumnTable } from "../src";

const table: ColumnTable = {
  id: "t",
  kind: "column",
  name: "g",
  columns: [
    { id: "a", name: "A", values: [4, 5, 6] },
    { id: "b", name: "B", values: [8, 9, 10] },
    { id: "c", name: "C", values: [380, 400, 420] },
  ],
};

describe("two-segment Y axis", () => {
  it("maps each segment linearly and leaves out the gap", () => {
    const s = brokenScale(0, 420, null, null, true, 20, 300, 0.5)!;
    expect(s).not.toBeNull();
    expect(s.norm(0)).toBeCloseTo(0);
    expect(s.norm(20)).toBeCloseTo(s.brk.t0);
    expect(s.norm(300)).toBeCloseTo(s.brk.t1);
    expect(s.norm(s.max)).toBeCloseTo(1);
    expect(s.norm(100)).toBeCloseTo(s.brk.t0);
    expect(s.value(s.norm(10))).toBeCloseTo(10);
    expect(s.value(s.norm(350))).toBeCloseTo(350);
    expect(s.ticks.some((t) => t > 20 && t < 300)).toBe(false);
    expect(s.ticks).toContain(0);
    expect(s.ticks).toContain(300);
  });

  it("is refused when the numbers make no sense", () => {
    expect(brokenScale(0, 420, null, null, true, 300, 20, 0.5)).toBeNull();
    expect(brokenScale(0, 100, null, null, true, 20, 300, 0.5)).toBeNull();
  });

  it("draws two axis segments, break marks and a blank band", () => {
    const g = newGraph("t", "bar", "g");
    g.yAxis.gap = { from: 20, to: 300, style: "slash", lowerPercent: 40 };
    const r = renderGraph(g, table);
    expect(r.svg).toContain('data-role="axis-gap"');
    expect((r.svg.match(/data-role="axis-break"/g) ?? []).length).toBe(2);
    expect(r.layout.yAxis.gap?.from).toBe(20);
    const plain = renderGraph(newGraph("t", "bar", "g"), table);
    expect(plain.svg).not.toContain("axis-gap");
  });

  it("falls back to one axis on a log scale", () => {
    const g = newGraph("t", "bar", "g");
    g.yAxis.scale = "log10";
    g.yAxis.gap = { from: 20, to: 300, style: "straight", lowerPercent: 50 };
    expect(renderGraph(g, table).svg).not.toContain("axis-gap");
  });

  it("suggests a gap between small and large groups", () => {
    const s = suggestGap([6, 10, 420]);
    expect(s.from).toBeGreaterThanOrEqual(10);
    expect(s.to).toBeLessThanOrEqual(420);
    expect(s.to).toBeGreaterThan(s.from);
  });
});
