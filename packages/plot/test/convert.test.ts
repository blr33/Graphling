import { describe, expect, it } from "vitest";
import { convertOptions, convertTable, needsConversion, newGraph, parseProject, rebuildConverted, renderGraph, sameContent, withoutExcluded, xyKey, columnKey, type ColumnTable, type XYTable } from "../src";

const xy: XYTable = {
  id: "src",
  kind: "xy",
  name: "Dose",
  xTitle: "Dose (uM)",
  x: [0, 1, 10],
  replicates: 2,
  datasets: [
    { id: "a", name: "WT", values: [[1, 2, 3], [3, 4, null]] },
    { id: "b", name: "KO", values: [[5, 6, 7], [7, 8, 9]] },
  ],
  excluded: [{ key: xyKey("a", 1, 1), reason: "bubble", at: "2026-01-01T00:00:00.000Z" }],
};

const col: ColumnTable = {
  id: "c0",
  kind: "column",
  name: "Groups",
  columns: [
    { id: "p", name: "0.1", values: [1, 2, 3] },
    { id: "q", name: "1", values: [4, 5] },
  ],
  excluded: [{ key: columnKey("p", 2), at: "2026-01-01T00:00:00.000Z" }],
};

describe("which graphs need conversion", () => {
  it("flags only mismatched table kinds", () => {
    expect(needsConversion(xy, "xy")).toBe(false);
    expect(needsConversion(xy, "box")).toBe(true);
    expect(needsConversion(col, "xy")).toBe(true);
    expect(convertOptions(col, "bar")).toEqual([]);
  });
  it("puts the most likely arrangement first", () => {
    expect(convertOptions(xy, "box")[0].layout).toBe("datasetsAsGroups");
    expect(convertOptions(xy, "heatmap")[0].layout).toBe("xAsRows");
    expect(convertOptions({ ...xy, datasets: xy.datasets.slice(0, 1) }, "scatter")[0].layout).toBe("xAsGroups");
    expect(convertOptions(col, "xy").map((o) => o.layout)).toEqual(["groupsAsX", "columnsAsDatasets"]);
  });
});

describe("XY to column", () => {
  it("one group per data set pools every Y value and keeps exclusions", () => {
    const t = convertTable(xy, "datasetsAsGroups") as ColumnTable;
    expect(t.kind).toBe("column");
    expect(t.derived).toMatchObject({ fromId: "src", layout: "datasetsAsGroups" });
    expect(t.columns.map((c) => c.name)).toEqual(["WT", "KO"]);
    expect(t.columns[0].values).toEqual([1, 3, 2, 4, 3]);
    expect(t.columns[1].values).toEqual([5, 7, 6, 8, 7, 9]);
    expect(t.excluded).toHaveLength(1);
    expect(t.excluded![0]).toMatchObject({ key: columnKey(t.columns[0].id, 3), reason: "bubble" });
    expect(withoutExcluded(t).columns[0].values).toEqual([1, 3, 2, null, 3]);
  });
  it("one group per X value", () => {
    const t = convertTable(xy, "xAsGroups") as ColumnTable;
    expect(t.columns.map((c) => c.name)).toEqual(["0", "1", "10"]);
    expect(t.columns[1].values).toEqual([2, 4, 6, 8]);
    expect(t.excluded![0].key).toBe(columnKey(t.columns[1].id, 1));
  });
  it("X values as row titles hold replicate means, without excluded values", () => {
    const t = convertTable(xy, "xAsRows") as ColumnTable;
    expect(t.rowNames).toEqual(["0", "1", "10"]);
    expect(t.columns[0].values).toEqual([2, 2, 3]);
    expect(t.columns[1].values).toEqual([6, 7, 8]);
    expect(t.excluded).toBeUndefined();
  });
  it("leaves the original table untouched", () => {
    const before = JSON.stringify(xy);
    convertTable(xy, "datasetsAsGroups");
    convertTable(xy, "xAsRows");
    expect(JSON.stringify(xy)).toBe(before);
  });
});

describe("column to XY", () => {
  it("each group at one X position uses numeric group names as X", () => {
    const t = convertTable(col, "groupsAsX") as XYTable;
    expect(t.x).toEqual([0.1, 1]);
    expect(t.replicates).toBe(3);
    expect(t.datasets[0].values).toEqual([[1, 4], [2, 5], [3, null]]);
    expect(t.excluded![0].key).toBe(xyKey(t.datasets[0].id, 2, 0));
  });
  it("falls back to 1, 2, 3 for text group names", () => {
    const t = convertTable({ ...col, columns: col.columns.map((c, i) => ({ ...c, name: ["WT", "KO"][i] })) }, "groupsAsX") as XYTable;
    expect(t.x).toEqual([1, 2]);
    expect(t.xTitle).toBe("Group");
  });
  it("each group as a data set", () => {
    const t = convertTable(col, "columnsAsDatasets") as XYTable;
    expect(t.x).toEqual([1, 2, 3]);
    expect(t.datasets.map((d) => d.values)).toEqual([[[1, 2, 3]], [[4, 5, null]]]);
  });
  it("rejects a layout meant for the other direction", () => {
    expect(() => convertTable(col, "xAsRows")).toThrow();
  });
});

describe("converted tables stay linked", () => {
  it("rebuilds from the edited original, keeping its own ids", () => {
    const t = convertTable(xy, "datasetsAsGroups") as ColumnTable;
    const edited: XYTable = { ...xy, datasets: [{ ...xy.datasets[0], values: [[10, 2, 3], [3, 4, null]] }, xy.datasets[1]] };
    expect(sameContent(convertTable(xy, "datasetsAsGroups"), t)).toBe(true);
    expect(sameContent(convertTable(edited, "datasetsAsGroups"), t)).toBe(false);
    const r = rebuildConverted({ ...t, name: "Mine" }, edited) as ColumnTable;
    expect(r.id).toBe(t.id);
    expect(r.name).toBe("Mine");
    expect(r.columns.map((c) => c.id)).toEqual(t.columns.map((c) => c.id));
    expect(r.columns[0].values[0]).toBe(10);
  });
  it("can switch arrangement", () => {
    const t = convertTable(xy, "datasetsAsGroups");
    const r = rebuildConverted(t, xy, "xAsRows") as ColumnTable;
    expect(r.id).toBe(t.id);
    expect(r.derived!.layout).toBe("xAsRows");
    expect(r.rowNames).toHaveLength(3);
  });
  it("survives saving and reopening, and drops a malformed link", () => {
    const t = convertTable(xy, "xAsRows");
    const p = parseProject(JSON.stringify({ format: "graphling-project", version: 1, name: "p", tables: [xy, t, { ...t, id: "bad", derived: { fromId: "src", layout: "nonsense" } }], analyses: [], graphs: [] }));
    expect(p.tables[1].derived).toMatchObject({ fromId: "src", layout: "xAsRows" });
    expect(p.tables[2].derived).toBeUndefined();
  });
  it("draws every graph type from a converted table", () => {
    for (const k of ["scatter", "bar", "box", "violin", "heatmap"] as const) {
      const layout = convertOptions(xy, k)[0].layout;
      const t = convertTable(xy, layout);
      expect(renderGraph(newGraph(t.id, k, "g"), t).svg).toContain("<svg");
    }
    const t = convertTable(col, "groupsAsX");
    expect(renderGraph(newGraph(t.id, "xy", "g"), t).svg).toContain("<svg");
  });
});
