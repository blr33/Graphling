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

describe("untrusted project files", () => {
  it("cannot inject markup through colours or names", async () => {
    const { parseProject, renderGraph, newColumnTable, newGraph, renderPage } = await import("../src/index");
    const t = newColumnTable("T", "starter");
    const g = newGraph(t.id, "bar", "G");
    const evil = `"/><img src=x onerror=alert(1)><x a="`;
    t.columns[0].name = evil;
    g.series[t.columns[0].id] = { color: evil };
    g.title = evil;
    g.yAxis.refLines = [{ id: evil, value: 1, dash: "solid", color: evil, width: 1, label: evil }];
    g.annotations = [{ id: evil, kind: "text", x: 1, y: 1, text: evil, color: evil }];
    const file = JSON.stringify({ format: "graphling-project", version: 1, name: "x", tables: [t], analyses: [], graphs: [g], layouts: [{ id: "l", name: "L", width: 100, height: 100, items: [{ id: evil, kind: "graph", graphId: g.id, x: 0, y: 0, scale: 1 }] }], __proto__: { polluted: true } });
    const p = parseProject(file);
    expect(p.graphs[0].series[t.columns[0].id].color).toBeUndefined();
    expect(p.graphs[0].yAxis.refLines![0].color).toBeUndefined();
    // Even without the file check, the renderer escapes everything it draws.
    const svg = renderGraph(g, t).svg;
    expect(svg).not.toMatch(/<img/);
    const page = renderPage(p.layouts![0], new Map([[g.id, { svg, width: 100, height: 100 }]])).svg;
    expect(page).not.toMatch(/<img/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects files that are not projects", async () => {
    const { parseProject } = await import("../src/index");
    expect(() => parseProject("not json")).toThrow(/not a readable project/);
    expect(() => parseProject('{"format":"other"}')).toThrow(/not a Graphling project/);
  });
});
