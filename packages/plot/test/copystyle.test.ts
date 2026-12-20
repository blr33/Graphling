import { describe, expect, it } from "vitest";
import { copyStyle, newColumnTable, newGraph, pasteStyle } from "../src";

describe("copy and paste style", () => {
  it("copies formatting but not data, titles or ranges", () => {
    const t1 = { ...newColumnTable("A", false), columns: [{ id: "a1", name: "x", values: [1] }, { id: "a2", name: "y", values: [2] }] };
    const t2 = { ...newColumnTable("B", false), columns: [{ id: "b1", name: "x", values: [1] }, { id: "b2", name: "y", values: [2] }] };
    const src = { ...newGraph(t1.id, "bar", "Source", "Y"), plotWidth: 222, palette: "Okabe-Ito", series: { a2: { color: "#ff0000" } }, yAxis: { ...newGraph(t1.id, "bar", "S").yAxis, title: "Signal", min: 0, max: 50, tickLabelSize: 9 } };
    const dst = { ...newGraph(t2.id, "scatter", "Target", "Other"), title: "Keep me" };
    const out = pasteStyle(dst, copyStyle(src as never, t1), t2);
    expect(out.plotWidth).toBe(222);
    expect(out.palette).toBe("Okabe-Ito");
    expect(out.series.b2).toEqual({ color: "#ff0000" });
    expect(out.yAxis.tickLabelSize).toBe(9);
    expect(out.yAxis.title).toBe(dst.yAxis.title);
    expect(out.yAxis.max).toBe(dst.yAxis.max);
    expect(out.title).toBe("Keep me");
    expect(out.kind).toBe("scatter");
    expect(out.tableId).toBe(t2.id);
  });
});
