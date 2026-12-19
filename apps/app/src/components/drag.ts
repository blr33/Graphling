/** Point in the drawing's own units (points), from a pointer event. */
export type Pt = { x: number; y: number };

/**
 * Starts a pointer drag on the element that received the event. `apply` gets the
 * pointer position in points on every move; `done` runs once at the end.
 */
export function startDrag(e: React.PointerEvent, toPt: (ev: { clientX: number; clientY: number }) => Pt, apply: (pt: Pt, start: Pt) => void, done?: (moved: boolean) => void) {
  e.preventDefault();
  e.stopPropagation();
  const el = e.currentTarget as HTMLElement;
  el.setPointerCapture(e.pointerId);
  const start = toPt(e);
  let moved = false;
  const move = (ev: PointerEvent) => {
    const pt = toPt(ev);
    if (!moved && Math.hypot(pt.x - start.x, pt.y - start.y) < 0.6) return;
    moved = true;
    apply(pt, start);
  };
  const up = () => {
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", up);
    done?.(moved);
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
}

export const round1 = (v: number) => Math.round(v * 10) / 10;
