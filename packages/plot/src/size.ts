// Physical sizes. Everything is drawn in points at the size it will print, so a graph's
// size and text are the same on screen rulers, in exports and in copies. This file holds the
// unit conversions, resizing (which never changes text), and the check against journal limits.

import type { Annotation, DataTable, GraphSpec, LayoutPage } from "./model";
import { itemBounds, type PlacedSource } from "./page";
import { renderGraph, type Rect, type RenderExtras } from "./render";
import { shapeBox } from "./shapes";
import { STYLES, type StyleName } from "./style";
import { ptToMm } from "./units";

/** Smallest plot area side, in points. */
export const MIN_PLOT = 30;

export interface GraphSize {
  /** Area inside the axes, in points. */
  plotWidth?: number;
  plotHeight?: number;
  /** The whole graph including labels and margins, in points. Takes precedence over the plot area. */
  width?: number;
  height?: number;
}

/**
 * Resizes a graph by changing the area inside its axes. Text, lines and symbols keep their size in
 * points. Text boxes, arrows and lines on the graph move with the data they sit on.
 */
export function resizeGraph(spec: GraphSpec, table: DataTable, extras: RenderExtras, size: GraphSize): GraphSpec {
  const before = renderGraph(spec, table, extras).layout;
  const side = (v: number | undefined, old: number) => (v !== undefined && Number.isFinite(v) ? Math.max(MIN_PLOT, v) : old);
  let next: GraphSpec = { ...spec, plotWidth: side(size.plotWidth, spec.plotWidth), plotHeight: side(size.plotHeight, spec.plotHeight) };
  let after = renderGraph(next, table, extras).layout;
  // Labels can take more or less room as the plot changes (angled names, more ticks), so close in on the overall size.
  for (let i = 0; i < 12 && (size.width !== undefined || size.height !== undefined); i++) {
    const dw = size.width === undefined ? 0 : size.width - after.width;
    const dh = size.height === undefined ? 0 : size.height - after.height;
    if (Math.abs(dw) < 0.005 && Math.abs(dh) < 0.005) break;
    next = { ...next, plotWidth: side(next.plotWidth + dw, next.plotWidth), plotHeight: side(next.plotHeight + dh, next.plotHeight) };
    after = renderGraph(next, table, extras).layout;
  }
  const l = spec.legend;
  if (l?.position === "free" && l.x !== undefined && l.y !== undefined) {
    // A dragged legend keeps its distance to the nearer side of the plot.
    const { w, h } = before.plot;
    next = { ...next, legend: { ...l, x: l.x > w / 2 ? l.x + after.plot.w - w : l.x, y: l.y > h / 2 ? l.y + after.plot.h - h : l.y } };
  }
  if (!spec.annotations?.length) return next;
  return { ...next, annotations: spec.annotations.map((a) => moveWithPlot(a, before.plot, after.plot)) };
}

/** Moves an annotation with the plot. A shape holding text keeps its size, so the text still fits.
 * Inside the plot a position keeps its share of the axis; outside, it keeps its distance to the nearest edge. */
function moveWithPlot(a: Annotation, p0: Rect, p1: Rect): Annotation {
  const along = (v: number, s0: number, l0: number, s1: number, l1: number) => (v < s0 ? s1 + (v - s0) : v > s0 + l0 ? s1 + l1 + (v - s0 - l0) : s1 + ((v - s0) / l0) * l1);
  const X = (x: number) => along(x, p0.x, p0.w, p1.x, p1.w);
  const Y = (y: number) => along(y, p0.y, p0.h, p1.y, p1.h);
  const tip = { ...(a.tipX !== undefined ? { tipX: X(a.tipX) } : {}), ...(a.tipY !== undefined ? { tipY: Y(a.tipY) } : {}) };
  if (a.kind === "shape" && a.text) {
    const b = shapeBox(a);
    const dx = X(b.x + b.w / 2) - (b.x + b.w / 2);
    const dy = Y(b.y + b.h / 2) - (b.y + b.h / 2);
    return { ...a, x: b.x + dx, y: b.y + dy, x2: b.x + b.w + dx, y2: b.y + b.h + dy, ...tip };
  }
  return { ...a, ...tip, x: X(a.x), y: Y(a.y), ...(a.x2 !== undefined ? { x2: X(a.x2) } : {}), ...(a.y2 !== undefined ? { y2: Y(a.y2) } : {}) };
}

export interface Measured {
  /** Printed size in points. */
  width: number;
  height: number;
  /** Smallest and largest text and line in points; null if there is none. Panel letters and superscripts are left out. */
  text: [number, number] | null;
  lines: [number, number] | null;
}

/** Reads the printed sizes back from a drawing made by renderGraph or renderPage, so they are what a file will hold. */
export function measureSvg(svg: string): Measured {
  const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const scales = [1];
  let text: [number, number] | null = null;
  let lines: [number, number] | null = null;
  const grow = (r: [number, number] | null, v: number): [number, number] => (r ? [Math.min(r[0], v), Math.max(r[1], v)] : [v, v]);
  for (const [tag, close, name] of svg.matchAll(/<(\/?)(g|text|line|path|rect|circle)\b[^>]*>/g)) {
    const scale = scales[scales.length - 1];
    if (name === "g") {
      if (close) scales.pop();
      else scales.push(scale * Number(/scale\(([\d.]+)\)/.exec(attr(tag, "transform") ?? "")?.[1] ?? 1));
      continue;
    }
    if (close) continue;
    const role = attr(tag, "data-role");
    if (name === "text") {
      const v = Number(attr(tag, "font-size")) * scale;
      if (v > 0 && role !== "panel-label" && role !== "superscript") text = grow(text, v);
    } else if (role !== "cell" && (attr(tag, "stroke") ?? "none") !== "none") {
      const v = Number(attr(tag, "stroke-width")) * scale;
      if (v > 0) lines = grow(lines, v);
    }
  }
  return { width: Number(box?.[1] ?? 0), height: Number(box?.[2] ?? 0), text, lines };
}

/** A journal's limits for a figure at its printed size. */
export interface JournalRules {
  /** Figure widths the journal prints, in mm. */
  widths: number[];
  /** Page depth in mm, where the journal states one. */
  maxHeight?: number;
}

/** Text and line limits live with each style preset, since the renderer follows them too. */
export const JOURNAL_RULES: Partial<Record<StyleName, JournalRules>> = {
  // nature.com/documents/nature-final-artwork.pdf
  Nature: { widths: [89, 120, 136, 183], maxHeight: 247 },
  Science: { widths: [57, 121, 184] },
  Cell: { widths: [85, 114, 174] },
};

const num = (v: number, d = 1) => String(Number(v.toFixed(d)));
export const rangeText = (r: [number, number], d = 1) => (num(r[0], d) === num(r[1], d) ? num(r[0], d) : `${num(r[0], d)}–${num(r[1], d)}`);
const list = (v: number[]) => `${v.slice(0, -1).join(", ")} or ${v[v.length - 1]}`;

/** Plain-English problems with a drawing at its printed size. `whole` is true for a complete figure, false for one panel. */
export function journalIssues(m: Measured, journal: StyleName, whole: boolean): string[] {
  const rules = JOURNAL_RULES[journal];
  if (!rules) return [];
  const out: string[] = [];
  const { textRange, minLine } = STYLES[journal].style;
  const w = ptToMm(m.width);
  const h = ptToMm(m.height);
  const widest = Math.max(...rules.widths);
  if (w > widest + 0.1) out.push(`${num(w)} mm wide; ${journal}'s widest figure is ${widest} mm.`);
  else if (whole && !rules.widths.some((x) => Math.abs(x - w) <= 0.1)) out.push(`${num(w)} mm wide; ${journal}'s figure widths are ${list(rules.widths)} mm.`);
  if (rules.maxHeight && h > rules.maxHeight + 0.1) out.push(`${num(h)} mm tall; ${journal}'s page is ${rules.maxHeight} mm deep.`);
  if (m.text && m.text[0] < textRange[0] - 0.01) out.push(`Smallest text is ${num(m.text[0], 2)} pt; ${journal}'s minimum is ${textRange[0]} pt.`);
  if (m.text && m.text[1] > textRange[1] + 0.01) out.push(`Largest text is ${num(m.text[1], 2)} pt; ${journal} asks for ${textRange[1]} pt or less.`);
  if (m.lines && m.lines[0] < minLine - 0.01) out.push(`Thinnest line is ${num(m.lines[0], 2)} pt; ${journal}'s minimum is ${minLine} pt.`);
  return out;
}

/** The journal a layout page is meant for: the one whose figure width it has, else its first graph's style. */
export function pageJournal(page: LayoutPage, firstStyle: StyleName): StyleName {
  const mm = ptToMm(page.width);
  const has = (j: StyleName) => JOURNAL_RULES[j]?.widths.some((w) => Math.abs(w - mm) <= 0.1);
  if (has(firstStyle)) return firstStyle;
  return (Object.keys(JOURNAL_RULES) as StyleName[]).find(has) ?? firstStyle;
}

/** Items that stick out past the page edge, with how far in points. They are cut off in exports. */
export function pageOverflow(page: LayoutPage, sources: Map<string, PlacedSource>): { id: string; by: number }[] {
  return page.items
    .map((i) => {
      const b = itemBounds(i, sources);
      return { id: i.id, by: Math.max(-b.x, -b.y, b.x + b.w - page.width, b.y + b.h - page.height) };
    })
    .filter((o) => o.by > 0.5);
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/**
 * Writes the resolution into a PNG. Without it, programs guess 72 or 96 dpi and show a 300 dpi picture
 * three to four times too large. Any resolution already in the file is replaced.
 */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunk = new Uint8Array(21);
  const cv = new DataView(chunk.buffer);
  cv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  const perMetre = Math.round(dpi / 0.0254);
  cv.setUint32(8, perMetre);
  cv.setUint32(12, perMetre);
  chunk[16] = 1;
  let crc = 0xffffffff;
  for (const b of chunk.subarray(4, 17)) crc = CRC[(crc ^ b) & 0xff] ^ (crc >>> 8);
  cv.setUint32(17, (crc ^ 0xffffffff) >>> 0);
  const parts: Uint8Array[] = [png.subarray(0, 33), chunk]; // signature and IHDR, then the resolution
  for (let at = 33; at + 12 <= png.length; ) {
    const end = at + 12 + view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type !== "pHYs" && type !== "eXIf") parts.push(png.subarray(at, end));
    at = end;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
