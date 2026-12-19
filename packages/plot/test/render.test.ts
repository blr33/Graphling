import { writeFileSync, mkdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newColumnTable, newGraph, newXYTable, renderGraph } from "../src";

const out = process.env.FACET_SVG_OUT;

describe("graph renderer", () => {
  const table = newColumnTable("Data 1", true);
  table.controlId = table.columns[0].id;
  for (const kind of ["scatter", "bar", "box"] as const) {
    it(`draws a ${kind} graph with axes, groups and brackets`, () => {
      const g = newGraph(table.id, kind, "Graph", "Response (units)");
      g.controlSeparator = true;
      const r = renderGraph(g, table, { brackets: [{ a: 0, b: 1, label: "**" }, { a: 0, b: 2, label: "****" }, { a: 0, b: 3, label: "ns" }] });
      expect(r.svg.startsWith("<svg")).toBe(true);
      expect(r.layout.groups).toHaveLength(4);
      expect(r.svg).toContain('data-role="separator"');
      expect(r.svg.match(/data-role="bracket"/g)).toHaveLength(3);
      for (const name of ["Control", "Drug A", "Response (units)"]) expect(r.svg).toContain(name);
      if (out) {
        mkdirSync(out, { recursive: true });
        writeFileSync(`${out}/${kind}.svg`, r.svg);
      }
    });
  }
  it("draws an XY graph with a fitted curve and legend", () => {
    const xy = newXYTable("XY", true);
    const g = newGraph(xy.id, "xy", "Dose response", "Response (%)");
    const r = renderGraph(g, xy, { fits: [{ datasetIndex: 0, f: (x) => 4 + 96 / (1 + 10 ** ((-7.2 - x) * 1.1)) }] });
    expect(r.svg).toContain('data-role="fit"');
    expect(r.svg).toContain("Wild type");
    if (out) writeFileSync(`${out}/xy.svg`, r.svg);
  });
  it("changing bar width changes every bar", () => {
    const g = newGraph(table.id, "bar", "G");
    const a = renderGraph({ ...g, barWidth: 0.4 }, table).layout.groups.map((x) => x.halfWidth);
    const b = renderGraph({ ...g, barWidth: 0.8 }, table).layout.groups.map((x) => x.halfWidth);
    b.forEach((w, i) => expect(w).toBeCloseTo(a[i] * 2));
  });
});
