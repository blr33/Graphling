// Outlines of the shapes that can be drawn on graphs and layout pages, as SVG path data.
import type { Annotation, ShapeKind } from "./model";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const n = (v: number) => String(Number(v.toFixed(2)));
const poly = (pts: [number, number][], close = true) => `M${pts.map(([x, y]) => `${n(x)},${n(y)}`).join("L")}${close ? "Z" : ""}`;

export const isCallout = (s?: ShapeKind) => s === "callout" || s === "calloutRound" || s === "calloutOval";
/** A bracket is an open line: it has no inside to fill or write in. */
export const isOpenShape = (s?: ShapeKind) => s === "bracket";

/** The box of a shape. Its two stored corners may be in any order after resizing. */
export function shapeBox(a: Annotation): Box {
  const x2 = a.x2 ?? a.x + 40;
  const y2 = a.y2 ?? a.y + 24;
  return { x: Math.min(a.x, x2), y: Math.min(a.y, y2), w: Math.abs(x2 - a.x), h: Math.abs(y2 - a.y) };
}

/** A rectangle with corner radius r and, if the tip lies outside it, a tail pointing at the tip. */
function rectPath({ x, y, w, h }: Box, r: number, tip?: [number, number]): string {
  const sides: { from: [number, number]; dir: [number, number]; len: number }[] = [
    { from: [x, y], dir: [1, 0], len: w },
    { from: [x + w, y], dir: [0, 1], len: h },
    { from: [x + w, y + h], dir: [-1, 0], len: w },
    { from: [x, y + h], dir: [0, -1], len: h },
  ];
  let tail = -1;
  if (tip) {
    // How far the tip is beyond each side: top, right, bottom, left.
    const out = [y - tip[1], tip[0] - (x + w), tip[1] - (y + h), x - tip[0]];
    const far = Math.max(...out);
    if (far > 0) tail = out.indexOf(far);
  }
  let d = "";
  sides.forEach((s, i) => {
    const at = (t: number): string => `${n(s.from[0] + s.dir[0] * t)},${n(s.from[1] + s.dir[1] * t)}`;
    d += i === 0 ? `M${at(r)}` : r ? `A${n(r)},${n(r)} 0 0 1 ${at(r)}` : "";
    if (i === tail && tip) {
      const half = Math.min((s.len - 2 * r) / 2, Math.min(w, h) * 0.18);
      const along = (tip[0] - s.from[0]) * s.dir[0] + (tip[1] - s.from[1]) * s.dir[1];
      const c = Math.max(r + half, Math.min(s.len - r - half, along));
      d += `L${at(c - half)}L${n(tip[0])},${n(tip[1])}L${at(c + half)}`;
    }
    d += `L${at(s.len - r)}`;
  });
  return `${d}${r ? `A${n(r)},${n(r)} 0 0 1 ${n(x + r)},${n(y)}` : ""}Z`;
}

function ovalPath({ x, y, w, h }: Box, tip?: [number, number]): string {
  const rx = w / 2;
  const ry = h / 2;
  const cx = x + rx;
  const cy = y + ry;
  if (tip && rx && ry && ((tip[0] - cx) / rx) ** 2 + ((tip[1] - cy) / ry) ** 2 > 1) {
    const t = Math.atan2((tip[1] - cy) / ry, (tip[0] - cx) / rx);
    const on = (a: number) => `${n(cx + rx * Math.cos(a))},${n(cy + ry * Math.sin(a))}`;
    return `M${on(t + 0.22)}A${n(rx)},${n(ry)} 0 1 1 ${on(t - 0.22)}L${n(tip[0])},${n(tip[1])}Z`;
  }
  return `M${n(x)},${n(cy)}A${n(rx)},${n(ry)} 0 1 1 ${n(x + w)},${n(cy)}A${n(rx)},${n(ry)} 0 1 1 ${n(x)},${n(cy)}Z`;
}

/** A right-pointing block arrow in a box of the given length and thickness, as [along, across] points. */
function blockArrow(len: number, thick: number): [number, number][] {
  const head = Math.min(len * 0.6, thick * 0.6);
  return [[0, thick * 0.25], [len - head, thick * 0.25], [len - head, 0], [len, thick / 2], [len - head, thick], [len - head, thick * 0.75], [0, thick * 0.75]];
}

export function shapePath(a: Annotation): string {
  const b = shapeBox(a);
  const { x, y, w, h } = b;
  const tip: [number, number] | undefined = isCallout(a.shape) ? [a.tipX ?? x + w * 0.2, a.tipY ?? y + h * 1.5] : undefined;
  const r = Math.min(w, h) * 0.22;
  switch (a.shape) {
    case "round":
      return rectPath(b, r);
    case "callout":
      return rectPath(b, 0, tip);
    case "calloutRound":
      return rectPath(b, r, tip);
    case "ellipse":
    case "calloutOval":
      return ovalPath(b, tip);
    case "triangle":
      return poly([[x + w / 2, y], [x + w, y + h], [x, y + h]]);
    case "diamond":
      return poly([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]]);
    case "blockRight":
      return poly(blockArrow(w, h).map(([s, t]) => [x + s, y + t]));
    case "blockLeft":
      return poly(blockArrow(w, h).map(([s, t]) => [x + w - s, y + t]));
    case "blockDown":
      return poly(blockArrow(h, w).map(([s, t]) => [x + t, y + s]));
    case "blockUp":
      return poly(blockArrow(h, w).map(([s, t]) => [x + t, y + h - s]));
    case "blockBoth": {
      const e = Math.min(w * 0.4, h * 0.6);
      return poly([[x, y + h / 2], [x + e, y], [x + e, y + h * 0.25], [x + w - e, y + h * 0.25], [x + w - e, y], [x + w, y + h / 2], [x + w - e, y + h], [x + w - e, y + h * 0.75], [x + e, y + h * 0.75], [x + e, y + h]]);
    }
    case "bracket":
      return poly([[x, y + h], [x, y], [x + w, y], [x + w, y + h]], false);
    default:
      return rectPath(b, 0);
  }
}
