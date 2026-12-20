import { describe, expect, it } from "vitest";
import { PANEL_GAP, panelLetters, readingOrder, snapMove } from "../src";

const page = { width: 500, height: 300 };
const other = { x: 100, y: 50, w: 100, h: 80 };

describe("layout snapping", () => {
  it("snaps a left edge to another panel's left edge and returns a guide", () => {
    const r = snapMove({ x: 0, y: 200, w: 60, h: 40 }, 98, 0, [other], page, 4);
    expect(r.dx).toBe(100);
    expect(r.guides).toContainEqual({ axis: "x", at: 100 });
  });

  it("snaps to the standard 3 mm gap beside a panel", () => {
    const r = snapMove({ x: 0, y: 50, w: 60, h: 80 }, 200 + PANEL_GAP + 2, 0, [other], page, 4);
    expect(r.dx).toBeCloseTo(200 + PANEL_GAP);
    expect(r.dy).toBe(0);
  });

  it("aligns tops", () => {
    const r = snapMove({ x: 300, y: 0, w: 60, h: 40 }, 0, 47, [other], page, 4);
    expect(r.dy).toBe(50);
  });

  it("leaves the move alone when nothing is near", () => {
    expect(snapMove({ x: 300, y: 200, w: 30, h: 20 }, 7, 9, [], page, 2)).toEqual({ dx: 7, dy: 9, guides: [] });
  });

  it("orders panels for lettering by row, then left to right", () => {
    const boxes: Record<string, { x: number; y: number; w: number; h: number }> = { a: { x: 200, y: 10, w: 90, h: 80 }, b: { x: 10, y: 12, w: 90, h: 80 }, c: { x: 10, y: 120, w: 90, h: 80 } };
    expect(readingOrder(["a", "b", "c"].map((id) => ({ id })), (t) => boxes[t.id]).map((t) => t.id)).toEqual(["b", "a", "c"]);
    expect(panelLetters(3, false)).toEqual(["a", "b", "c"]);
    expect(panelLetters(28, true).slice(25)).toEqual(["Z", "AA", "AB"]);
  });
});
