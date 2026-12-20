import { describe, expect, it } from "vitest";
import { bracketText, newColumnTable, newGraph, renderGraph } from "../src";

const table = { ...newColumnTable("T", false), columns: ["A", "B", "C", "D"].map((n, i) => ({ id: n, name: n, values: [1 + i, 2 + i, 3 + i] })) };
const ys = (svg: string) => [...svg.matchAll(/<g data-role="bracket"><path d="M[\d.]+,[\d.]+L[\d.]+,([\d.]+)/g)].map((m) => Number(m[1]));

describe("significance brackets", () => {
  it("labels with asterisks, exact P values or both", () => {
    const br = { a: 0, b: 1, label: "**", p: 0.0042 };
    expect(bracketText(br, "stars")).toBe("**");
    expect(bracketText(br, "p")).toBe("P = 0.0042");
    expect(bracketText(br, "both")).toBe("P = 0.0042 **");
    expect(bracketText({ ...br, p: 1e-7 }, "p")).toBe("P < 0.0001");
    expect(bracketText({ a: 0, b: 1, label: "ns" }, "p")).toBe("ns");
  });

  it("new graphs show exact P values", () => {
    expect(newGraph("t", "bar", "G").bracketLabel).toBe("p");
  });

  it("disjoint brackets are not pushed up; overlapping ones stack", () => {
    const g = { ...newGraph(table.id, "bar", "G"), bracketLabel: "stars" as const };
    const y1 = ys(renderGraph(g, table, { brackets: [{ a: 0, b: 1, label: "*" }, { a: 2, b: 3, label: "*" }] }).svg);
    expect(Math.abs(y1[0] - y1[1])).toBeLessThan(5);
    const y2 = ys(renderGraph(g, table, { brackets: [{ a: 0, b: 1, label: "*" }, { a: 0, b: 2, label: "*" }, { a: 0, b: 3, label: "*" }] }).svg);
    expect(y2[1]).toBeLessThan(y2[0]);
    expect(y2[2]).toBeLessThan(y2[1]);
  });

  it("long exact-P labels on neighbouring brackets do not collide", () => {
    const g = { ...newGraph(table.id, "bar", "G"), bracketLabel: "p" as const };
    const y = ys(renderGraph(g, table, { brackets: [{ a: 0, b: 1, label: "*", p: 0.0123 }, { a: 1, b: 2, label: "*", p: 0.0456 }] }).svg);
    expect(Math.abs(y[0] - y[1])).toBeGreaterThan(5);
  });
});
