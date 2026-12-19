import type { Annotation, Rect } from "@graphling/plot";
import { round1, startDrag, type Pt } from "./drag";

interface Props {
  annotations: Annotation[];
  bounds: { id: string; bounds: Rect }[];
  /** Screen pixels per point. */
  k: number;
  selected: string[];
  toPt: (ev: { clientX: number; clientY: number }) => Pt;
  onSelect: (id: string, additive: boolean) => void;
  /** Moves every selected item by the same amount (so a group drags together). */
  onMove: (ids: string[], dx: number, dy: number) => void;
  onChange: (id: string, patch: Partial<Annotation>, coalesce: string) => void;
  onOpen: (id: string, at: { x: number; y: number }) => void;
}

/** Invisible hit areas over text boxes, arrows and lines: click to select, drag to move, double-click for options. */
export function AnnotationHandles(p: Props) {
  const { k } = p;
  return (
    <>
      {p.bounds.map(({ id, bounds: b }) => {
        const a = p.annotations.find((x) => x.id === id);
        if (!a) return null;
        const on = p.selected.includes(id);
        return (
          <div key={id}>
            <div
              className={`ann-hit ${on ? "on" : ""}`}
              data-ann-hit={id}
              title="Drag to move. Double-click for options."
              style={{ left: (b.x - 1.5) * k, top: (b.y - 1.5) * k, width: (b.w + 3) * k, height: (b.h + 3) * k }}
              onPointerDown={(e) => {
                const additive = e.shiftKey || e.metaKey || e.ctrlKey;
                if (!on || additive) p.onSelect(id, additive);
                const ids = on && !additive ? p.selected : [id];
                let last = { x: 0, y: 0 };
                startDrag(e, p.toPt, (pt, s) => {
                  const dx = round1(pt.x - s.x);
                  const dy = round1(pt.y - s.y);
                  p.onMove(ids, dx - last.x, dy - last.y);
                  last = { x: dx, y: dy };
                });
              }}
              onDoubleClick={(e) => (e.stopPropagation(), p.onOpen(id, { x: e.clientX, y: e.clientY }))}
            />
            {on && a.kind !== "text" && (
              <>
                {(["start", "end"] as const).map((end) => (
                  <div
                    key={end}
                    className="end-handle"
                    title="Drag to move this end"
                    style={{ left: (end === "start" ? a.x : a.x2 ?? a.x) * k - 5, top: (end === "start" ? a.y : a.y2 ?? a.y) * k - 5 }}
                    onPointerDown={(e) =>
                      startDrag(e, p.toPt, (pt) => {
                        let x = round1(pt.x);
                        let y = round1(pt.y);
                        // Shift keeps the line horizontal, vertical or at 45°.
                        if (e.shiftKey) {
                          const ox = end === "start" ? a.x2 ?? a.x : a.x;
                          const oy = end === "start" ? a.y2 ?? a.y : a.y;
                          const ang = Math.round(Math.atan2(y - oy, x - ox) / (Math.PI / 4)) * (Math.PI / 4);
                          const len = Math.hypot(x - ox, y - oy);
                          x = round1(ox + Math.cos(ang) * len);
                          y = round1(oy + Math.sin(ang) * len);
                        }
                        p.onChange(id, end === "start" ? { x, y } : { x2: x, y2: y }, `${id}-${end}`);
                      })
                    }
                  />
                ))}
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

/** A new annotation centred near a point. */
export function makeAnnotation(kind: Annotation["kind"], id: string, at: Pt, fontSize: number): Annotation {
  if (kind === "text") return { id, kind, x: round1(at.x - 15), y: round1(at.y), text: "Text", fontSize, color: "#000000" };
  return { id, kind, x: round1(at.x - 20), y: round1(at.y), x2: round1(at.x + 20), y2: round1(at.y), color: "#000000", width: 0.75, dash: "solid" };
}
