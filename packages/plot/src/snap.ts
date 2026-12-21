// Magnetic snapping for figure layouts: a moving box snaps to the edges and centres of
// other boxes, to a standard gap beside them, and to the page edges and centre, and the
// lines it snapped to are returned so they can be drawn as guides. Idea from SigCurve's
// figure composer (github.com/jameshyojaelee/SigCurve, MIT licence).

import type { Rect } from "./render";
import { PT_PER_MM } from "./units";

export interface SnapGuide {
  /** "x": a vertical line at x = at; "y": a horizontal line at y = at. */
  axis: "x" | "y";
  at: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: SnapGuide[];
}

/** Standard gap between panels: 3 mm, in points. */
export const PANEL_GAP = 3 * PT_PER_MM;

/**
 * Adjusts a proposed move so the moving box lines up with nearby targets.
 * `box` is the moving selection's box before the move, `dx`/`dy` the proposed move,
 * `tolerance` the snapping distance in points.
 */
export function snapMove(box: Rect, dx: number, dy: number, others: Rect[], page: { width: number; height: number }, tolerance: number): SnapResult {
  const axis = (a: "x" | "y") => {
    const pos = a === "x" ? box.x + dx : box.y + dy;
    const size = a === "x" ? box.w : box.h;
    const pageSize = a === "x" ? page.width : page.height;
    // Edges of the moving box: start, centre, end.
    const mine = [0, size / 2, size];
    const targets: { at: number; guide: number; gapOnly?: boolean }[] = [
      { at: 0, guide: 0 },
      { at: pageSize / 2, guide: pageSize / 2 },
      { at: pageSize, guide: pageSize },
    ];
    for (const o of others) {
      const s = a === "x" ? o.x : o.y;
      const e = s + (a === "x" ? o.w : o.h);
      targets.push({ at: s, guide: s }, { at: (s + e) / 2, guide: (s + e) / 2 }, { at: e, guide: e });
      // A standard gap after or before the other box (the guide marks the other box's edge).
      targets.push({ at: e + PANEL_GAP, guide: e, gapOnly: true }, { at: s - PANEL_GAP, guide: s, gapOnly: true });
    }
    let best: { shift: number; guide: number } | null = null;
    for (const [k, m] of mine.entries()) {
      for (const t of targets) {
        // Gap targets apply only to the leading edge meeting the other box's trailing edge and vice versa.
        if (t.gapOnly && k === 1) continue;
        const shift = t.at - (pos + m);
        if (Math.abs(shift) <= tolerance && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, guide: t.guide };
      }
    }
    return best;
  };
  const sx = axis("x");
  const sy = axis("y");
  const guides: SnapGuide[] = [];
  if (sx) guides.push({ axis: "x", at: sx.guide });
  if (sy) guides.push({ axis: "y", at: sy.guide });
  return { dx: dx + (sx?.shift ?? 0), dy: dy + (sy?.shift ?? 0), guides };
}

/** Graphs in reading order (top to bottom by row, then left to right), for lettering panels. */
export function readingOrder<T extends { id: string }>(items: T[], boxOf: (t: T) => Rect): T[] {
  const withBox = items.map((t) => ({ t, b: boxOf(t) }));
  withBox.sort((p, q) => p.b.y - q.b.y);
  const rows: (typeof withBox)[] = [];
  for (const it of withBox) {
    const row = rows.find((r) => Math.abs(r[0].b.y - it.b.y) < Math.min(r[0].b.h, it.b.h) / 2);
    if (row) row.push(it);
    else rows.push([it]);
  }
  return rows.flatMap((r) => r.sort((p, q) => p.b.x - q.b.x).map((x) => x.t));
}

/** Panel letters a, b, c… (or A, B, C…) for n panels; after z they continue aa, ab…. */
export function panelLetters(n: number, upper: boolean): string[] {
  return Array.from({ length: n }, (_, i) => {
    const s = i < 26 ? String.fromCharCode(97 + i) : String.fromCharCode(97 + Math.floor(i / 26) - 1) + String.fromCharCode(97 + (i % 26));
    return upper ? s.toUpperCase() : s;
  });
}
