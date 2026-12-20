import { describe, expect, it } from "vitest";
import { columnKey, describeExclusion, newColumnTable, renderGraph, newGraph, toggleExclusion, withoutExcluded, xyKey, type XYTable } from "../src";
import { parseProject } from "../src/validate";

describe("excluding values", () => {
  it("blanks excluded values for analyses and keeps them in the table", () => {
    const t0 = newColumnTable("T", false);
    const t = { ...t0, columns: [{ id: "a", name: "A", values: [1, 2, 300] }] };
    const ex = toggleExclusion(t, columnKey("a", 2), "pipetting error");
    expect(ex.columns[0].values[2]).toBe(300);
    expect(withoutExcluded(ex).columns[0].values).toEqual([1, 2, null]);
    expect(describeExclusion(ex, columnKey("a", 2))).toEqual({ where: "A, row 3", value: 300 });
    expect(toggleExclusion(ex, columnKey("a", 2)).excluded).toBeUndefined();
  });

  it("works for XY replicates", () => {
    const t: XYTable = { id: "x", kind: "xy", name: "XY", xTitle: "X", x: [1, 2], replicates: 2, datasets: [{ id: "d", name: "D", values: [[1, 2], [3, 4]] }] };
    const ex = toggleExclusion(t, xyKey("d", 1, 0));
    expect(withoutExcluded(ex).datasets[0].values).toEqual([[1, 2], [null, 4]]);
  });

  it("excluded points are not drawn", () => {
    const t0 = newColumnTable("T", false);
    const t = { ...t0, columns: [{ id: "a", name: "A", values: [1, 2, 3] }] };
    const g = newGraph(t.id, "scatter", "G");
    const all = renderGraph(g, t).svg.match(/<circle/g)?.length ?? 0;
    const fewer = renderGraph(g, toggleExclusion(t, columnKey("a", 0))).svg.match(/<circle/g)?.length ?? 0;
    expect(fewer).toBe(all - 1);
  });

  it("survives saving and opening", () => {
    const p = { format: "graphling-project", version: 1, name: "p", tables: [{ id: "t", kind: "column", name: "T", columns: [], excluded: [{ key: "a:1", at: "2026-12-20", reason: "x" }, { bad: 1 }] }], analyses: [], graphs: [], layouts: [], sources: [] };
    const t = parseProject(JSON.stringify(p)).tables[0];
    expect(t.excluded).toEqual([{ key: "a:1", at: "2026-12-20", reason: "x" }]);
  });
});
