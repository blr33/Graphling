import { isCallout, type Annotation, type Rect, type ShapeKind } from "@graphling/plot";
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

/** Moves every point of an annotation by the same amount. */
export function moveAnnotation(a: Annotation, dx: number, dy: number): Annotation {
  const out = { ...a, x: round1(a.x + dx), y: round1(a.y + dy) };
  if (a.x2 !== undefined) Object.assign(out, { x2: round1(a.x2 + dx), y2: round1((a.y2 ?? a.y) + dy) });
  if (a.tipX !== undefined) Object.assign(out, { tipX: round1(a.tipX + dx), tipY: round1((a.tipY ?? a.y) + dy) });
  return out;
}

type XKey = "x" | "x2" | "tipX";
type YKey = "y" | "y2" | "tipY";
/** The points that can be dragged: both ends of a line, the four corners of a shape, and a callout's tail. */
const handlesOf = (a: Annotation): [XKey, YKey][] => [
  ["x", "y"],
  ["x2", "y2"],
  ...(a.kind === "shape" ? ([["x2", "y"], ["x", "y2"]] as [XKey, YKey][]) : []),
  ...(isCallout(a.shape) ? ([["tipX", "tipY"]] as [XKey, YKey][]) : []),
];

/** Only the border of an unfilled shape catches the pointer, so the graph behind it stays clickable. */
const FRAME = "polygon(evenodd, -4px -4px, calc(100% + 4px) -4px, calc(100% + 4px) calc(100% + 4px), -4px calc(100% + 4px), -4px -4px, 8px 8px, calc(100% - 8px) 8px, calc(100% - 8px) calc(100% - 8px), 8px calc(100% - 8px), 8px 8px)";

/** Invisible hit areas over text boxes, arrows, lines and shapes: click to select, drag to move, double-click for options. */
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
              style={{ left: (b.x - 1.5) * k, top: (b.y - 1.5) * k, width: (b.w + 3) * k, height: (b.h + 3) * k, ...(a.kind === "shape" && !a.fillColor && !a.text ? { clipPath: FRAME } : {}) }}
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
                {handlesOf(a).map(([kx, ky]) => (
                  <div
                    key={kx + ky}
                    className="end-handle"
                    title={kx === "tipX" ? "Drag to aim the tail" : a.kind === "shape" ? "Drag to resize" : "Drag to move this end"}
                    style={{ left: (a[kx] ?? a.x) * k - 5, top: (a[ky] ?? a.y) * k - 5 }}
                    onPointerDown={(e) =>
                      startDrag(e, p.toPt, (pt) => {
                        let x = round1(pt.x);
                        let y = round1(pt.y);
                        if (e.shiftKey && kx !== "tipX") {
                          const ox = (kx === "x" ? a.x2 : a.x) ?? a.x;
                          const oy = (ky === "y" ? a.y2 : a.y) ?? a.y;
                          if (a.kind === "shape") {
                            // Shift keeps a shape as wide as it is tall.
                            const side = Math.max(Math.abs(x - ox), Math.abs(y - oy));
                            x = round1(ox + Math.sign(x - ox || 1) * side);
                            y = round1(oy + Math.sign(y - oy || 1) * side);
                          } else {
                            // Shift keeps a line horizontal, vertical or at 45°.
                            const ang = Math.round(Math.atan2(y - oy, x - ox) / (Math.PI / 4)) * (Math.PI / 4);
                            const len = Math.hypot(x - ox, y - oy);
                            x = round1(ox + Math.cos(ang) * len);
                            y = round1(oy + Math.sin(ang) * len);
                          }
                        }
                        p.onChange(id, { [kx]: x, [ky]: y }, `${id}-${kx}${ky}`);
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

/** Everything the insert menus can add: text, lines and shapes. */
export type InsertKind = "text" | "line" | "dashed" | "arrow" | "arrow2" | ShapeKind;

/** A new annotation centred near a point. */
export function makeAnnotation(kind: InsertKind, id: string, at: Pt, fontSize: number, text = "Text"): Annotation {
  const color = "#000000";
  if (kind === "text") return { id, kind, x: round1(at.x - (text.length > 1 ? 15 : fontSize / 3)), y: round1(at.y), text, fontSize, color };
  if (kind === "line" || kind === "dashed" || kind === "arrow" || kind === "arrow2")
    return { id, kind: kind === "arrow" || kind === "arrow2" ? "arrow" : "line", x: round1(at.x - 20), y: round1(at.y), x2: round1(at.x + 20), y2: round1(at.y), color, width: 0.75, dash: kind === "dashed" ? "dashed" : "solid", ...(kind === "arrow2" ? { bothEnds: true } : {}) };
  const tall = kind === "blockUp" || kind === "blockDown";
  const [w, h] = kind === "bracket" ? [40, 5] : kind === "blockRight" || kind === "blockLeft" || kind === "blockBoth" ? [36, 16] : tall ? [16, 32] : kind === "diamond" || kind === "triangle" ? [28, 24] : [40, 24];
  const a: Annotation = { id, kind: "shape", shape: kind, x: round1(at.x - w / 2), y: round1(at.y - h / 2), x2: round1(at.x + w / 2), y2: round1(at.y + h / 2), color, width: 0.75, dash: "solid", fontSize };
  // Callouts are for writing in, so they start with text on white and a tail pointing down.
  return isCallout(kind) ? { ...a, text, fillColor: "#ffffff", tipX: round1(at.x - w * 0.3), tipY: round1(at.y + h) } : a;
}

/** Heading of the options card for an annotation. */
export const annotationTitle = (a?: Annotation) => (a?.kind === "text" ? "Text box" : a?.kind === "shape" ? (isCallout(a.shape) ? "Callout" : a.shape === "bracket" ? "Bracket" : "Shape") : "Arrow or line");
