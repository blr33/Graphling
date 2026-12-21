import { describe, expect, it } from "vitest";
import { annotationBounds, annotationSvg, shapePath, type Annotation, type ShapeKind } from "../src";

const KINDS: ShapeKind[] = ["rect", "round", "ellipse", "triangle", "diamond", "blockRight", "blockLeft", "blockUp", "blockDown", "blockBoth", "callout", "calloutRound", "calloutOval", "bracket"];
const shape = (s: ShapeKind, more: Partial<Annotation> = {}): Annotation => ({ id: "a", kind: "shape", shape: s, x: 10, y: 20, x2: 50, y2: 44, color: "#000000", ...more });

describe("shapes", () => {
  it.each(KINDS)("%s has a finite outline", (k) => {
    const d = shapePath(shape(k));
    expect(d.startsWith("M")).toBe(true);
    expect(d).not.toMatch(/NaN|Infinity|undefined/);
    expect(d.endsWith("Z")).toBe(k !== "bracket");
  });

  it("draws the same outline whichever corner was dragged past the other", () => {
    for (const k of KINDS.filter((x) => !x.startsWith("callout"))) expect(shapePath(shape(k, { x: 50, y: 44, x2: 10, y2: 20 }))).toBe(shapePath(shape(k)));
  });

  it("points a callout's tail at its tip on any side, and drops it when the tip is inside", () => {
    for (const k of ["callout", "calloutRound", "calloutOval"] as const) {
      for (const [tipX, tipY] of [[30, 0], [80, 30], [30, 70], [-10, 30]]) expect(shapePath(shape(k, { tipX, tipY }))).toContain(`L${tipX},${tipY}L`.slice(0, k === "calloutOval" ? -1 : undefined));
      expect(shapePath(shape(k, { tipX: 30, tipY: 32 }))).not.toContain("L30,32");
    }
    expect(annotationBounds(shape("callout", { tipX: 30, tipY: 70 }))).toEqual({ x: 10, y: 20, w: 40, h: 50 });
  });

  it("writes escaped, centred text and no fill unless one is set", () => {
    const svg = annotationSvg(shape("rect", { text: "a < b" }), "Arial");
    expect(svg).toContain('fill="none"');
    expect(svg).toContain('text-anchor="middle"');
    expect(svg).toContain("a &lt; b");
    expect(annotationSvg(shape("rect", { fillColor: "#ff0000" }), "Arial")).toContain('fill="#ff0000"');
  });

  it("puts a head on both ends of a double-headed arrow", () => {
    const heads = (a: Partial<Annotation>) => (annotationSvg({ id: "a", kind: "arrow", x: 0, y: 0, x2: 40, y2: 0, color: "#000000", ...a }, "Arial").match(/<path/g) ?? []).length;
    expect(heads({})).toBe(1);
    expect(heads({ bothEnds: true })).toBe(2);
  });
});
