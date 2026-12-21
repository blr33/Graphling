import { describe, expect, it } from "vitest";
import { journalIssues, measureSvg, mmToPt, newGraph, newLayout, newColumnTable, PAGE_SIZES, pageJournal, pageOverflow, parseProject, ptToMm, renderGraph, renderPage, resizeGraph, setPngDpi, STYLES, type GraphSpec, type PlacedSource, type StyleName } from "../src";

const table = newColumnTable("Data", true);
const graph = (over: Partial<GraphSpec> = {}, style: StyleName = "Nature"): GraphSpec => ({ ...newGraph(table.id, "bar", "Graph", "Fold change", style), ...over });
const sizes = (svg: string) => [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => m[1]);
const source = (g: GraphSpec): PlacedSource => {
  const r = renderGraph(g, table);
  return { svg: r.svg, width: r.layout.width, height: r.layout.height };
};

describe("printed size", () => {
  it("resizing a graph never changes text, line or symbol sizes", () => {
    const g = graph({ title: "Title", panelLabel: "a" });
    const big = resizeGraph(g, table, {}, { plotWidth: g.plotWidth * 2.3, plotHeight: g.plotHeight * 1.7 });
    const [a, b] = [renderGraph(g, table).svg, renderGraph(big, table).svg];
    expect(new Set(sizes(b))).toEqual(new Set(sizes(a)));
    expect(measureSvg(b).lines).toEqual(measureSvg(a).lines);
    expect([big.fontSize, big.lineWidth, big.symbolSize]).toEqual([g.fontSize, g.lineWidth, g.symbolSize]);
  });

  it("sets the whole graph to an exact size in mm, labels included", () => {
    for (const w of [40, 57, 89, 183]) {
      const g = resizeGraph(graph(), table, {}, { width: mmToPt(w), height: mmToPt(50) });
      const m = measureSvg(renderGraph(g, table).svg);
      expect(ptToMm(m.width)).toBeCloseTo(w, 2);
      expect(ptToMm(m.height)).toBeCloseTo(50, 2);
    }
  });

  it("keeps annotations on the data they mark when a graph is resized", () => {
    const g = graph();
    const p0 = renderGraph(g, table).layout.plot;
    g.annotations = [{ id: "a", kind: "arrow", x: p0.x + p0.w / 2, y: p0.y + p0.h / 4, x2: p0.x - 5, y2: p0.y + p0.h, color: "#000000" }];
    const big = resizeGraph(g, table, {}, { plotWidth: 200, plotHeight: 160 });
    const p1 = renderGraph(big, table).layout.plot;
    const a = big.annotations![0];
    expect(a.x).toBeCloseTo(p1.x + p1.w / 2);
    expect(a.y).toBeCloseTo(p1.y + p1.h / 4);
    expect(a.x2).toBeCloseTo(p1.x - 5);
    expect(a.y2).toBeCloseTo(p1.y + p1.h);
  });

  it("journal pages are exactly the journal's width, and older rounded pages are corrected on opening", () => {
    expect(ptToMm(PAGE_SIZES[0].width)).toBeCloseTo(89, 6);
    expect(renderPage(newLayout("L"), new Map()).svg).toContain('width="518.74pt"');
    const old = { format: "graphling-project", version: 1, name: "p", tables: [], analyses: [], graphs: [], layouts: [{ id: "l", name: "L", width: 519, height: 340, items: [] }] };
    expect(ptToMm(parseProject(JSON.stringify(old)).layouts![0].width)).toBeCloseTo(183, 6);
  });

  it("a graph has the same size and text on a layout page, and copied from it, as on its own", () => {
    const g = graph();
    const src = new Map([[g.id, source(g)]]);
    const page = { ...newLayout("L"), items: [{ id: "i", kind: "graph" as const, graphId: g.id, x: 20, y: 30, scale: 1 }] };
    const alone = measureSvg(src.get(g.id)!.svg);
    expect(measureSvg(renderPage(page, src).svg).text).toEqual(alone.text);
    expect(measureSvg(renderPage(page, src, ["i"]).svg)).toEqual(alone);
  });

  it("measures text that an older file scaled down, and reports it", () => {
    const g = graph();
    const page = { ...newLayout("L"), items: [{ id: "i", kind: "graph" as const, graphId: g.id, x: 0, y: 0, scale: 0.5 }] };
    const m = measureSvg(renderPage(page, new Map([[g.id, source(g)]])).svg);
    expect(m.text).toEqual([3, 3.5]);
    expect(journalIssues(m, "Nature", true).join()).toContain("Smallest text is 3 pt; Nature's minimum is 5 pt.");
  });

  it("every journal preset starts within its own limits, with title, stars and heat map text", () => {
    for (const style of Object.keys(STYLES) as StyleName[]) {
      for (const kind of ["scatter", "bar", "box", "violin", "heatmap"] as const) {
        const g = { ...newGraph(table.id, kind, "G", "Fold change", style), title: "Title", panelLabel: "a", bracketLabel: "stars" as const };
        if (kind === "heatmap") g.heatmap = { ...g.heatmap!, second: "pctCol" };
        g.yAxis = { ...g.yAxis, refLines: [{ id: "r", value: 1, dash: "dashed", color: "#000000", width: 0.5, label: "limit" }] };
        const m = measureSvg(renderGraph(g, table, { brackets: [{ a: 0, b: 1, label: "**", p: 0.004 }] }).svg);
        expect([style, kind, journalIssues(m, style, false)]).toEqual([style, kind, []]);
      }
    }
  });

  it("flags a width the journal does not print, and items cut off by the page edge", () => {
    const m = { width: mmToPt(100), height: 100, text: null, lines: null };
    expect(journalIssues(m, "Nature", true)[0]).toContain("89, 120, 136 or 183 mm");
    expect(journalIssues(m, "Nature", false)).toEqual([]);
    expect(journalIssues({ ...m, width: mmToPt(190) }, "Nature", false)).toHaveLength(1);
    expect(pageJournal({ ...newLayout("L"), width: mmToPt(174) }, "Nature")).toBe("Cell");
    const g = graph();
    const page = { ...newLayout("L", 100, 300), items: [{ id: "i", kind: "graph" as const, graphId: g.id, x: 0, y: 0, scale: 1 }] };
    const s = source(g);
    expect(pageOverflow(page, new Map([[g.id, s]]))[0].by).toBeCloseTo(s.width - 100);
  });

  it("writes the resolution into a PNG, replacing any already there", () => {
    const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
    const once = setPngDpi(png, 72);
    const out = setPngDpi(once, 300);
    expect(out.length).toBe(png.length + 21);
    const at = Buffer.from(out).indexOf("pHYs");
    expect(new DataView(out.buffer).getUint32(at + 4)).toBe(11811); // 300 dpi in pixels per metre
    expect(Buffer.from(out).subarray(-12).equals(Buffer.from(png).subarray(-12))).toBe(true);
  });
});

describe("annotations on resized graphs", () => {
  it("a box with text keeps its size and stays centred on its data", () => {
    const g = graph();
    const p0 = renderGraph(g, table).layout.plot;
    const at = (p: typeof p0, t: number) => p.x + p.w * t;
    g.annotations = [{ id: "s", kind: "shape", shape: "rect", text: "EC50", x: at(p0, 0.5) - 10, y: p0.y + 10, x2: at(p0, 0.5) + 10, y2: p0.y + 22, color: "#000000" }];
    const big = resizeGraph(g, table, {}, { plotWidth: 220 });
    const a = big.annotations![0];
    expect(a.x2! - a.x).toBeCloseTo(20);
    expect((a.x + a.x2!) / 2).toBeCloseTo(at(renderGraph(big, table).layout.plot, 0.5));
  });
});
