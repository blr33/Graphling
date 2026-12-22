import { describe, expect, it } from "vitest";
import {
  columnKey, convertOptions, convertTable, copyStyle, fitGroupedWidth, groupedCells, layoutsFrom, newGraph, newGroupedTable, parseGroupedBlock, parseProject, pasteStyle,
  rebuildConverted, refitGroupedWidth, renderGraph, resizeGraph, sameContent, splitNames, withoutExcluded, xyKey,
  type ColumnTable, type GroupedTable, type XYTable,
} from "../src";

const table: GroupedTable = {
  id: "t",
  kind: "grouped",
  name: "Response",
  rowNames: ["Vehicle", "Drug"],
  replicates: 3,
  datasets: [
    { id: "wt", name: "WT", values: [[1, 4], [2, 5], [3, 6]] },
    { id: "ko", name: "KO", values: [[1, 2], [1.5, 2.5], [2, null]] },
  ],
};
const column = (names: string[], values: (number | null)[][], rowNames?: string[]): ColumnTable => ({ id: "c", kind: "column", name: "Data", columns: names.map((name, i) => ({ id: `c${i}`, name, values: values[i] })), rowNames });
const roles = (svg: string, role: string) => [...svg.matchAll(new RegExp(`data-role="${role}"`, "g"))].length;
const block = (s: string) => s.split("\n").map((l) => l.split("|"));

describe("grouped graphs", () => {
  it("draws every value, one X label per category, and a legend naming each group once", () => {
    const { svg, layout } = renderGraph(newGraph("t", "groupedDot", "g"), table);
    expect(roles(svg, "point")).toBe(11);
    expect(roles(svg, "legend-item")).toBe(2);
    for (const s of ["Vehicle", "Drug", "WT", "KO"]) expect(svg.split(`>${s}</text>`)).toHaveLength(2);
    expect(layout.groups.map((g) => g.seriesId)).toEqual(["wt", "ko", "wt", "ko"]);
    // Groups in a category sit closer together than groups in different categories.
    const x = layout.groups.map((g) => g.cx);
    expect(x[1] - x[0]).toBeLessThan(x[2] - x[1]);
  });
  it("gives a group the same colour in every category and in the legend", () => {
    const g = { ...newGraph("t", "groupedBar", "g"), series: { ko: { color: "#123456" } } };
    const { svg } = renderGraph(g, table);
    expect(svg.split('fill="#123456"')).toHaveLength(4);
    expect(roles(svg, "bar")).toBe(4);
    expect(roles(svg, "point")).toBe(11);
  });
  it("keeps the whole legend inside the drawing wherever it is put", () => {
    const g = newGraph("t", "groupedDot", "g");
    const long = { ...table, datasets: table.datasets.map((d) => ({ ...d, name: `${d.name} with a rather long name` })) };
    for (const legend of [{ position: "right" }, { position: "top" }, { position: "free", x: 90, y: 100 }, { position: "free", x: -500, y: -500 }] as const) {
      const { layout } = renderGraph({ ...g, legend }, long);
      const l = layout.legend!;
      expect(l.x).toBeGreaterThanOrEqual(0);
      expect(l.y).toBeGreaterThanOrEqual(0);
      expect(l.x + l.w).toBeLessThanOrEqual(layout.width);
      expect(l.y + l.h).toBeLessThanOrEqual(layout.height);
      if (legend.position === "top") expect(l.y + l.h).toBeLessThan(layout.plot.y);
    }
  });
  it("can hide the legend, and show one on a column graph", () => {
    expect(renderGraph({ ...newGraph("t", "groupedDot", "g"), legend: { position: "right", show: false } }, table).layout.legend).toBeUndefined();
    const c = column(["A", "B"], [[1, 2], [3, 4]]);
    expect(renderGraph(newGraph("c", "scatter", "g"), c).layout.legend).toBeUndefined();
    expect(roles(renderGraph({ ...newGraph("c", "scatter", "g"), legend: { position: "right", show: true } }, c).svg, "legend-item")).toBe(2);
  });
  it("draws empty tables, empty cells and log axes without invalid numbers", () => {
    for (const t of [newGroupedTable("e", "empty"), { ...table, datasets: [] }, { ...table, datasets: [table.datasets[0], { id: "x", name: "None", values: [[null, null]] }] }])
      for (const kind of ["groupedDot", "groupedBar"] as const) {
        const g = newGraph("t", kind, "g");
        expect(renderGraph(g, t).svg).not.toMatch(/NaN|Infinity/);
        expect(renderGraph({ ...g, yAxis: { ...g.yAxis, scale: "log10" } }, t).svg).not.toMatch(/NaN|Infinity/);
      }
    // An empty cell does not throw away the range of the others.
    const t = { ...table, datasets: [table.datasets[0], { id: "x", name: "None", values: [[null, null]] }] };
    expect(renderGraph(newGraph("t", "groupedDot", "g"), t).layout.yAxis.max).toBeGreaterThanOrEqual(6);
  });
  it("places a bracket over the two groups that were compared", () => {
    const { svg, layout } = renderGraph(newGraph("t", "groupedDot", "g"), table, { brackets: [{ a: 2, b: 3, label: "*", p: 0.02 }] });
    const d = /data-role="bracket"><path d="M([\d.]+),[\d.]+L[\d.]+,[\d.]+L([\d.]+),/.exec(svg)!;
    expect(Number(d[1])).toBeCloseTo(layout.groups[2].cx, 1);
    expect(Number(d[2])).toBeCloseTo(layout.groups[3].cx, 1);
    expect(groupedCells(table).columns[2]).toMatchObject({ name: "Drug: WT", values: [4, 5, 6] });
  });
  it("leaves out excluded values", () => {
    const t = { ...table, excluded: [{ key: xyKey("wt", 2, 1), at: "" }] };
    expect(roles(renderGraph(newGraph("t", "groupedDot", "g"), t).svg, "point")).toBe(10);
  });
  it("widens for more groups, but never over a width the user set", () => {
    const big = { ...table, rowNames: ["a", "b", "c", "d", "e"], datasets: ["1", "2", "3"].map((id) => ({ id, name: id, values: [[1, 2, 3, 4, 5]] })) };
    const g = fitGroupedWidth(newGraph("t", "groupedDot", "g"), table);
    expect(refitGroupedWidth(g, table, big).plotWidth).toBeGreaterThan(g.plotWidth);
    expect(refitGroupedWidth({ ...g, plotWidth: 77 }, table, big).plotWidth).toBe(77);
  });
  it("copies the legend with the style and keeps a dragged legend by the same edge on resize", () => {
    const g = { ...newGraph("t", "groupedDot", "g"), legend: { position: "free" as const, x: 90, y: 5 } };
    expect(pasteStyle(newGraph("t", "groupedBar", "h"), copyStyle(g, table), table).legend).toEqual(g.legend);
    const wide = resizeGraph(g, table, {}, { plotWidth: g.plotWidth + 40 });
    expect(wide.legend).toEqual({ position: "free", x: 130, y: 5 });
  });
});

describe("splitting names into two variables", () => {
  it("finds the separator that makes both parts repeat", () => {
    expect(splitNames(["WT vehicle", "WT drug 1", "KO vehicle", "KO drug 1"])).toMatchObject({ first: ["WT", "KO"], last: ["vehicle", "drug 1"] });
    expect(splitNames(["Drug A 1 uM", "Drug A_10 uM", "x"])).toBeNull();
    expect(splitNames(["Day 1: WT", "Day 1: KO", "Day 2: WT"])).toMatchObject({ first: ["Day 1", "Day 2"], last: ["WT", "KO"] });
    expect(splitNames(["Vehicle (WT)", "Vehicle (KO)", "Drug (WT)", "Drug (KO)"])).toMatchObject({ first: ["Vehicle", "Drug"], last: ["WT", "KO"] });
  });
  it("does not split names that share no pattern", () => {
    expect(splitNames(["Control", "Drug A", "Drug B"])).toBeNull();
    expect(splitNames(["Drug A", "Drug B", "Drug C"])).toBeNull();
  });
});

describe("converting to and from grouped tables", () => {
  it("reads repeated row titles as replicates and carries exclusions", () => {
    const c = { ...column(["WT", "KO"], [[1, 2, 3, 4], [5, 6, null, 8]], ["Veh", "Veh", "Drug", ""]), excluded: [{ key: columnKey("c1", 3), reason: "bubble", at: "" }] };
    expect(convertOptions(c, "groupedDot")[0].layout).toBe("rowsAsCategories");
    const t = convertTable(c, "rowsAsCategories") as GroupedTable;
    expect(t).toMatchObject({ kind: "grouped", rowNames: ["Veh", "Drug"], replicates: 2 });
    expect(t.datasets.map((d) => d.values)).toEqual([[[1, 3], [2, 4]], [[5, 8], [6, null]]]);
    expect(withoutExcluded(t).datasets[1].values[0]).toEqual([5, null]);
    expect(t.excluded![0].reason).toBe("bubble");
  });
  it("splits column titles either way round", () => {
    const c = column(["WT vehicle", "WT drug", "KO vehicle", "KO drug"], [[1, 2], [3], [5, 6], [7, 8]]);
    expect(convertOptions(c, "groupedBar").map((o) => o.layout)).toEqual(["splitFirst", "splitLast", "oneCategory"]);
    const t = convertTable(c, "splitLast") as GroupedTable;
    expect(t.rowNames).toEqual(["vehicle", "drug"]);
    expect(t.datasets.map((d) => [d.name, d.values])).toEqual([["WT", [[1, 3], [2, null]]], ["KO", [[5, 7], [6, 8]]]]);
    expect((convertTable(c, "splitFirst") as GroupedTable).rowNames).toEqual(["WT", "KO"]);
  });
  it("always offers every group side by side", () => {
    const c = column(["Control", "Drug"], [[1, 2], [3, null]]);
    expect(convertOptions(c, "groupedDot").map((o) => o.layout)).toEqual(["oneCategory"]);
    expect((convertTable(c, "oneCategory") as GroupedTable).datasets.map((d) => d.values)).toEqual([[[1], [2]], [[3], [null]]]);
  });
  it("goes back to column and XY tables without losing values", () => {
    expect((convertTable(table, "cellsAsGroups") as ColumnTable).columns.map((c) => [c.name, c.values])).toEqual([
      ["Vehicle: WT", [1, 2, 3]], ["Vehicle: KO", [1, 1.5, 2]], ["Drug: WT", [4, 5, 6]], ["Drug: KO", [2, 2.5, null]],
    ]);
    expect(convertTable(table, "xAsRows")).toMatchObject({ rowNames: ["Vehicle", "Drug"], columns: [{ values: [2, 5] }, { values: [1.5, 2.25] }] });
    expect((convertTable(table, "rowsAsX") as XYTable).x).toEqual([1, 2]);
    expect((convertTable({ ...table, rowNames: ["0", "10"] }, "rowsAsX") as XYTable).x).toEqual([0, 10]);
    const xy = convertTable(table, "rowsAsX") as XYTable;
    expect((convertTable(xy, "xAsCategories") as GroupedTable).datasets.map((d) => d.values)).toEqual(table.datasets.map((d) => d.values));
  });
  it("rebuilds, and falls back rather than failing when titles no longer split", () => {
    const c = column(["WT vehicle", "WT drug", "KO vehicle", "KO drug"], [[1], [3], [5], [7]]);
    const t = convertTable(c, "splitLast");
    const again = rebuildConverted(t, c);
    expect(sameContent(t, again)).toBe(true);
    expect((again as GroupedTable).datasets.map((d) => d.id)).toEqual((t as GroupedTable).datasets.map((d) => d.id));
    const renamed = { ...c, columns: c.columns.map((x, i) => ({ ...x, name: `n${i}` })) };
    expect((rebuildConverted(t, renamed) as GroupedTable).datasets).toHaveLength(4);
    expect(layoutsFrom(renamed, "splitLast")).toEqual(["splitLast", "oneCategory"]);
    expect(layoutsFrom(table, "cellsAsGroups")).toEqual(["cellsAsGroups", "datasetsAsGroups", "xAsRows"]);
  });
});

describe("pasting a whole grouped table", () => {
  it("reads a grid with merged or repeated group titles", () => {
    for (const head of ["|WT||KO|", "|WT|WT|KO|KO"]) {
      expect(parseGroupedBlock(block(`${head}\nVehicle|1|2|3|4\nDrug|5|6|7|`))).toEqual({
        rowNames: ["Vehicle", "Drug"],
        replicates: 2,
        datasets: [{ name: "WT", values: [[1, 5], [2, 6]] }, { name: "KO", values: [[3, 7], [4, null]] }],
      });
    }
  });
  it("reads a grid whose categories repeat down the side", () => {
    expect(parseGroupedBlock(block("|WT|KO\nVeh|1|2\nVeh|3|4\nDrug|5|6"))).toMatchObject({ rowNames: ["Veh", "Drug"], replicates: 2, datasets: [{ values: [[1, 5], [3, null]] }, { values: [[2, 6], [4, null]] }] });
  });
  it("reads a list of category, group and value, with or without titles", () => {
    const list = "Veh|WT|1\nVeh|KO|2\nDrug|WT|3\nVeh|WT|4";
    const want = { rowNames: ["Veh", "Drug"], replicates: 2, datasets: [{ name: "WT", values: [[1, 3], [4, null]] }, { name: "KO", values: [[2, null], [null, null]] }] };
    expect(parseGroupedBlock(block(list))).toEqual(want);
    expect(parseGroupedBlock(block(`Treatment|Genotype|Signal\n${list}`))).toEqual(want);
  });
  it("leaves plain blocks to ordinary pasting", () => {
    expect(parseGroupedBlock(block("1|2|3\n4|5|6"))).toBeNull();
    expect(parseGroupedBlock(block("Veh|1|2\nDrug|3|4"))).toBeNull();
  });
});

describe("saved projects", () => {
  it("keeps grouped tables and legends, and drops malformed ones", () => {
    const g = { ...newGraph("t", "groupedDot", "g"), legend: { position: "free" as const, x: 4, y: 5, show: true } };
    const save = (graph: object, t: object = table) => parseProject(JSON.stringify({ format: "graphling-project", version: 1, name: "p", tables: [t], analyses: [], graphs: [graph] }));
    const p = save(g);
    expect(p.tables[0]).toEqual(table);
    expect(p.graphs[0].legend).toEqual(g.legend);
    expect(save({ ...g, legend: { position: "javascript:" } }).graphs[0].legend).toBeUndefined();
    const odd = save(g, { ...table, rowNames: [1, "Drug"], replicates: 1e9 }).tables[0] as GroupedTable;
    expect(odd.rowNames).toEqual(["", "Drug"]);
    expect(odd.replicates).toBeLessThanOrEqual(1000);
    expect(() => renderGraph(p.graphs[0], odd)).not.toThrow();
  });
});
