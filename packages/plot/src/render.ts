import { describe } from "@graphling/stats";
import { withoutExcluded } from "./exclusions";
import { baseKind, CLUSTER, groupedRowName, groupedRows } from "./grouped";
import { DEFAULT_HEATMAP, DEFAULT_LEGEND, DEFAULT_SEPARATOR, DEFAULT_VALUE_LABELS, type Annotation, type AxisSpec, type Cell, type ColumnTable, type DataTable, type GraphSpec, type GroupedTable, type HeatmapOptions, type LineDash, type XYTable } from "./model";
import { brokenScale, linearScale, logScale, splitPower, type Scale, type ScaleBreak } from "./scale";
import { isCallout, isOpenShape, shapeBox, shapePath } from "./shapes";
import { PALETTES, mapColor, palette, seriesColor, styleFor, textWidth, type GraphStyle } from "./style";

export interface Bracket {
  /** Group indexes joined by the bracket. */
  a: number;
  b: number;
  /** Asterisks or "ns". */
  label: string;
  /** The P value behind the label, when known, for exact-P labels. */
  p?: number;
}

/** Bracket text in the graph's chosen form: asterisks, the exact P value, or both. */
export function bracketText(br: Bracket, mode: "stars" | "p" | "both" | undefined): string {
  if (!mode || mode === "stars" || br.p === undefined || !Number.isFinite(br.p)) return br.label;
  const exact = br.p < 0.0001 ? "P < 0.0001" : `P = ${Number(br.p.toPrecision(2))}`;
  return mode === "p" ? exact : `${exact} ${br.label === "ns" ? "" : br.label}`.trim();
}

export interface FitCurve {
  datasetIndex: number;
  f: (x: number) => number;
}

export interface RenderExtras {
  brackets?: Bracket[];
  fits?: FitCurve[];
  style?: GraphStyle;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Geometry the app uses to place drag handles and selection outlines over the graph. */
export interface Layout {
  width: number;
  height: number;
  plot: Rect;
  /** Center of each group's slot (column graphs), in graph coordinates. */
  slot: number;
  /** Drawn groups. On grouped graphs one series appears once per category. */
  groups: { seriesId: string; cx: number; halfWidth: number; bounds: Rect }[];
  yAxis: { min: number; max: number; log: boolean; gap?: ScaleBreak; region: Rect };
  xAxis: { min: number; max: number; log: boolean; region: Rect } | null;
  /** The graph title's box, when there is a title. */
  title?: Rect;
  /** The legend's box, when it is shown. */
  legend?: Rect;
  /** Reference lines, with their position in graph points, for drag handles. */
  refLines: { id: string; axis: "x" | "y"; pos: number }[];
  /** Bounds of each annotation, for selection and dragging. */
  annotations: { id: string; bounds: Rect }[];
  /** Control separator lines, for double-click handles. */
  separators?: { x: number; y1: number; y2: number }[];
}

export interface Rendered {
  svg: string;
  layout: Layout;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f2 = (n: number) => (Math.round(n * 100) / 100).toString();

class Svg {
  parts: string[] = [];
  constructor(private style: GraphStyle) {}
  line(x1: number, y1: number, x2: number, y2: number, stroke: string, width: number, extra = "") {
    this.parts.push(`<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${esc(stroke)}" stroke-width="${f2(width)}"${extra.includes("stroke-linecap=") ? "" : ' stroke-linecap="square"'}${extra}/>`);
  }
  rect(x: number, y: number, w: number, h: number, fill: string, stroke: string, width: number, extra = "") {
    this.parts.push(`<rect x="${f2(x)}" y="${f2(y)}" width="${f2(Math.max(0, w))}" height="${f2(Math.max(0, h))}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${f2(width)}"${extra}/>`);
  }
  path(d: string, fill: string, stroke: string, width: number, extra = "") {
    this.parts.push(`<path d="${d}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${f2(width)}" stroke-linejoin="round"${extra}/>`);
  }
  text(x: number, y: number, s: string, size: number, anchor: "start" | "middle" | "end", extra = "") {
    this.parts.push(
      `<text x="${f2(x)}" y="${f2(y)}" font-family="${esc(this.style.fontFamily)}" ${extra.includes("font-weight=") ? "" : `font-weight="${this.style.fontWeight}" `}font-size="${f2(size)}" text-anchor="${anchor}" fill="#000000"${extra}>${esc(s)}</text>`,
    );
  }
  symbol(kind: string, x: number, y: number, size: number, fill: string, stroke: string, extra = "") {
    const r = size / 2;
    const sw = Math.max(0.25, this.style.minLine, this.style.errorBarWidth * 0.75);
    if (kind === "square") this.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8, fill, stroke, sw, extra);
    else if (kind === "triangle") this.path(`M${f2(x)},${f2(y - r * 1.1)}L${f2(x + r)},${f2(y + r * 0.75)}L${f2(x - r)},${f2(y + r * 0.75)}Z`, fill, stroke, sw, extra);
    else if (kind === "diamond") this.path(`M${f2(x)},${f2(y - r * 1.2)}L${f2(x + r * 1.2)},${f2(y)}L${f2(x)},${f2(y + r * 1.2)}L${f2(x - r * 1.2)},${f2(y)}Z`, fill, stroke, sw, extra);
    else this.parts.push(`<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(r)}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${f2(sw)}"${extra}/>`);
  }
  raw(s: string) {
    this.parts.push(s);
  }
}

function errorRange(values: Cell[], kind: GraphSpec["errorBars"]): { center: number; lo: number; hi: number; n: number } {
  const d = describe(values);
  let lo = d.mean;
  let hi = d.mean;
  if (d.n > 1) {
    if (kind === "SD") [lo, hi] = [d.mean - d.sd, d.mean + d.sd];
    else if (kind === "SEM") [lo, hi] = [d.mean - d.sem, d.mean + d.sem];
    else if (kind === "CI95") [lo, hi] = [d.ciLow, d.ciHigh];
    else if (kind === "range") [lo, hi] = [d.min, d.max];
  }
  return { center: d.mean, lo, hi, n: d.n };
}

/** Spreads points horizontally so symbols in a column do not overlap (a simple beeswarm). */
function swarm(ys: number[], diameter: number, maxHalf: number): number[] {
  const order = ys.map((y, i) => [y, i] as const).sort((a, b) => a[0] - b[0]);
  const placed: { x: number; y: number }[] = [];
  const xs = new Array<number>(ys.length).fill(0);
  for (const [y, i] of order) {
    let best = 0;
    for (let k = 0; k < 200; k++) {
      const off = k === 0 ? 0 : Math.ceil(k / 2) * (diameter * 0.55) * (k % 2 ? 1 : -1);
      if (Math.abs(off) > maxHalf) break;
      if (placed.every((p) => (p.x - off) ** 2 + (p.y - y) ** 2 >= diameter * diameter * 0.9)) {
        best = off;
        break;
      }
      best = off;
    }
    xs[i] = best;
    placed.push({ x: best, y });
  }
  return xs;
}

export function renderGraph(spec: GraphSpec, table0: DataTable, extras: RenderExtras = {}): Rendered {
  // Excluded values stay in the table but are not drawn.
  const table = withoutExcluded(table0);
  if (table.kind === "column" && spec.kind === "heatmap") return renderHeatmap(spec, table, extras);
  if (table.kind === "grouped") return renderGrouped(spec, table, extras);
  return table.kind === "column" ? renderColumn(spec, table, extras) : renderXY(spec, table, extras);
}

/** One entry in the legend. `swatch` is a filled square, for bars, boxes and violins. */
interface LegendEntry {
  id: string;
  name: string;
  fill: string;
  mark: "swatch" | "circle" | "square" | "triangle" | "diamond";
}

interface LegendPlan {
  /** Extra room the legend needs above the plot. */
  top: number;
  /** The legend's box once the plot is placed. */
  place: (plot: Rect) => Rect;
  draw: (svg: Svg, plot: Rect) => Rect;
}

/** Works out the legend's size and place. Returns null when it is hidden. */
function planLegend(spec: GraphSpec, style: GraphStyle, entries: LegendEntry[], byDefault: boolean): LegendPlan | null {
  const opt = { ...DEFAULT_LEGEND, ...spec.legend };
  if (!entries.length || !(opt.show ?? byDefault)) return null;
  const fs = spec.fontSize;
  const size = within(fs * style.tickLabelScale, style, fs);
  const mark = Math.max(...entries.map((e) => (e.mark === "swatch" ? size * 0.85 : spec.symbolSize)));
  const toText = mark * 1.5 + fs * 0.4;
  const rowH = Math.max(size * 1.5, mark * 1.2);
  const widths = entries.map((e) => toText + textWidth(e.name, size));
  // Each entry's place inside the box: one column, or for "top" as many per row as the plot is wide.
  const at: { x: number; y: number }[] = [];
  let w = Math.max(...widths);
  let h = rowH * entries.length;
  if (opt.position === "top") {
    const gap = fs;
    let x = 0;
    let row = 0;
    w = 0;
    entries.forEach((_, i) => {
      if (x > 0 && x + widths[i] > spec.plotWidth) {
        x = 0;
        row++;
      }
      at.push({ x, y: rowH * (row + 0.5) });
      w = Math.max(w, x + widths[i]);
      x += widths[i] + gap;
    });
    h = rowH * (row + 1);
  } else entries.forEach((_, i) => at.push({ x: 0, y: rowH * (i + 0.5) }));

  const finite = (v: number | undefined, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-2000, Math.min(2000, v)) : d);
  const place = (plot: Rect): Rect => {
    if (opt.position === "top") return { x: plot.x + Math.max(0, (plot.w - w) / 2), y: plot.y - h - fs * 0.4, w, h };
    if (opt.position === "free") return { x: Math.max(style.margin, plot.x + finite(opt.x, plot.w - w)), y: Math.max(style.margin, plot.y + finite(opt.y, 0)), w, h };
    return { x: plot.x + plot.w + fs - mark / 2, y: plot.y + fs * 0.6 - rowH / 2, w, h };
  };
  return {
    top: opt.position === "top" ? h + fs * 0.4 : 0,
    place,
    draw: (svg, plot) => {
      const box = place(plot);
      svg.raw(`<g data-role="legend">`);
      entries.forEach((e, i) => {
        const cx = box.x + at[i].x + mark / 2;
        const cy = box.y + at[i].y;
        svg.raw(`<g data-role="legend-item" data-series="${esc(e.id)}">`);
        if (e.mark === "swatch") svg.rect(cx - mark / 2, cy - mark / 2, mark, mark, e.fill, palette(spec.palette).stroke, spec.lineWidth);
        else svg.symbol(e.mark, cx, cy, spec.symbolSize, e.fill, "#000000");
        svg.text(box.x + at[i].x + toText, cy + size * 0.35, e.name, size, "start", ` font-weight="400"`);
        svg.raw(`</g>`);
      });
      svg.raw(`</g>`);
      return box;
    },
  };
}

/** Grows the drawing so a legend that was dragged past the right or bottom edge is not cut off. */
function withLegend(width: number, height: number, legend: LegendPlan | null, plot: Rect, margin: number): [number, number] {
  if (!legend) return [width, height];
  const b = legend.place(plot);
  return [Math.max(width, b.x + b.w + margin), Math.max(height, b.y + b.h + margin)];
}

/** A grouped graph is a column graph whose columns are gathered into categories and share their group's colour. */
function renderGrouped(spec: GraphSpec, table: GroupedTable, extras: RenderExtras): Rendered {
  const rows = Math.max(1, groupedRows(table));
  const categories = Array.from({ length: rows }, (_, r) => (groupedRows(table) ? groupedRowName(table, r) : ""));
  const cells: ColumnTable = {
    id: table.id,
    kind: "column",
    name: table.name,
    columns: categories.flatMap((_, r) => table.datasets.map((d) => ({ id: d.id, name: d.name, values: d.values.map((v) => v[r] ?? null) }))),
  };
  return renderColumn({ ...spec, kind: baseKind(spec.kind) }, cells, extras, categories);
}

function makeScale(axis: GraphSpec["yAxis"], lo: number, hi: number, includeZero: boolean, allowGap = false, bars = false): Scale {
  const g = axis.gap;
  if (allowGap && g && axis.scale === "linear") {
    const b = brokenScale(lo, hi, axis.min, axis.max, includeZero, Number(g.from), Number(g.to), Number(g.lowerPercent) / 100, axis.tickInterval);
    if (b) return b;
  }
  if (axis.scale === "linear") return linearScale(lo, hi, axis.min, axis.max, includeZero, axis.tickInterval);
  return logScale(lo, hi, axis.min, axis.max, { scale: axis.scale, tickFormat: axis.tickFormat, minorTicks: axis.minorTicks !== false, bars });
}

/** Raised exponents are drawn smaller than the rest of the tick label. */
const EXP_SCALE = 0.7;

const tickLabelWidth = (label: string, size: number) => {
  const p = splitPower(label);
  return p ? textWidth(p.base, size) + textWidth(p.exp, size * EXP_SCALE) : textWidth(label, size);
};

/**
 * Draws a tick label. Powers are two plain text elements that meet at one point, because
 * PDF and Illustrator do not reliably keep superscript formatting.
 */
function drawTickLabel(svg: Svg, x: number, y: number, label: string, size: number, anchor: "middle" | "end") {
  const p = splitPower(label);
  if (!p) return svg.text(x, y, label, size, anchor);
  const expW = textWidth(p.exp, size * EXP_SCALE);
  const join = anchor === "end" ? x - expW : x + (textWidth(p.base, size) - expW) / 2;
  svg.text(join, y, p.base, size, "end");
  svg.text(join + size * 0.04, y - size * 0.38, p.exp, size * EXP_SCALE, "start", ` data-role="superscript"`);
}

/**
 * How many table values are at or below zero on an axis that is logarithmic. They have no
 * logarithm, so they are not drawn; the app tells the user rather than dropping them silently.
 */
export function hiddenByLog(spec: GraphSpec, table0: DataTable): { x: number; y: number } {
  if (spec.kind === "heatmap") return { x: 0, y: 0 };
  const table = withoutExcluded(table0);
  const count = (cells: Cell[]) => cells.filter((v) => typeof v === "number" && v <= 0).length;
  const y = spec.yAxis.scale === "linear" ? 0 : table.kind === "column" ? table.columns.reduce((n, c) => n + count(c.values), 0) : (table.datasets as { values: Cell[][] }[]).reduce((n, d) => n + d.values.reduce((k, col) => k + count(col), 0), 0);
  return { x: table.kind === "xy" && spec.xAxis.scale !== "linear" ? count(table.x) : 0, y };
}

/** Tick mark length for an axis: its own setting, or the style's default. */
const tickLen = (axis: AxisSpec, style: GraphStyle) => (axis.tickLength != null && axis.tickLength >= 0 ? axis.tickLength : style.tickLength);
/** Tick label size for an axis: its own setting, or the style's default. */
const tickFont = (axis: AxisSpec, style: GraphStyle, fs: number) => (axis.tickLabelSize && axis.tickLabelSize > 0 ? axis.tickLabelSize : fs * style.tickLabelScale);
/** Text sized relative to the graph's font stays within the journal's limits (or at the chosen font size, if that is outside them). */
const within = (size: number, style: GraphStyle, fs: number) => Math.min(Math.max(style.textRange[1], fs), Math.max(Math.min(style.textRange[0], fs), size));
const dashArray = (d: LineDash | undefined, w: number) => (d === "dashed" ? ` stroke-dasharray="${f2(w * 6 + 2)} ${f2(w * 4 + 1.5)}"` : d === "dotted" ? ` stroke-dasharray="${f2(Math.max(w, 0.4))} ${f2(w * 3 + 1)}" stroke-linecap="round"` : "");

/** Space taken to the left of the plot by the Y axis ticks, labels and title. */
function yAxisWidth(scale: Scale, style: GraphStyle, spec: GraphSpec) {
  const fontSize = spec.fontSize;
  const tickSize = tickFont(spec.yAxis, style, fontSize);
  const labelW = Math.max(...scale.ticks.map((t) => tickLabelWidth(scale.format(t), tickSize)), 0);
  return (style.tickDirection === "out" ? tickLen(spec.yAxis, style) : 0) + style.tickLabelGap + labelW + (spec.yAxis.title ? style.axisTitleGap + fontSize : 0);
}

/** Reference lines across the plot at data values on either axis. */
function drawRefLines(svg: Svg, axis: AxisSpec, which: "x" | "y", toPos: (v: number) => number, plot: Rect, fs: number, style: GraphStyle, out: Layout["refLines"]) {
  const size = within(fs * 0.85, style, fs);
  for (const r of axis.refLines ?? []) {
    if (!Number.isFinite(r.value)) continue;
    const pos = toPos(r.value);
    if (!Number.isFinite(pos)) continue;
    if (which === "y" ? pos < plot.y - 0.5 || pos > plot.y + plot.h + 0.5 : pos < plot.x - 0.5 || pos > plot.x + plot.w + 0.5) continue;
    const extra = `${dashArray(r.dash, r.width)} data-role="refline" data-ref="${esc(r.id)}"`;
    if (which === "y") svg.line(plot.x, pos, plot.x + plot.w, pos, r.color, r.width, extra);
    else svg.line(pos, plot.y, pos, plot.y + plot.h, r.color, r.width, extra);
    if (r.label) {
      if (which === "y") svg.text(plot.x + plot.w - 1, pos - fs * 0.25, r.label, size, "end", ` font-weight="400"`);
      else svg.text(pos + 2, plot.y + fs * 0.9, r.label, size, "start", ` font-weight="400"`);
    }
    out.push({ id: r.id, axis: which, pos });
  }
}

/** Approximate box of an annotation, for selection and layout. */
export function annotationBounds(a: Annotation): Rect {
  if (a.kind === "text") {
    const size = a.fontSize ?? 7;
    const lines = (a.text ?? "").split("\n");
    const w = Math.max(size, ...lines.map((l) => textWidth(l, size) * (a.bold ? 1.08 : 1)));
    return { x: a.x, y: a.y - size * 0.85, w, h: size * 1.2 * lines.length };
  }
  if (a.kind === "shape") {
    const b = shapeBox(a);
    if (!isCallout(a.shape)) return b;
    const x = Math.min(b.x, a.tipX ?? b.x);
    const y = Math.min(b.y, a.tipY ?? b.y);
    return { x, y, w: Math.max(b.x + b.w, a.tipX ?? b.x) - x, h: Math.max(b.y + b.h, a.tipY ?? b.y) - y };
  }
  const x2 = a.x2 ?? a.x + 30;
  const y2 = a.y2 ?? a.y;
  const pad = 3;
  return { x: Math.min(a.x, x2) - pad, y: Math.min(a.y, y2) - pad, w: Math.abs(x2 - a.x) + 2 * pad, h: Math.abs(y2 - a.y) + 2 * pad };
}

/** SVG markup for one annotation. Arrowheads are filled paths, not markers, so they survive PDF and Illustrator. */
export function annotationSvg(a: Annotation, fontFamily: string): string {
  const color = a.color || "#000000";
  if (a.kind === "text") {
    const size = a.fontSize ?? 7;
    const lines = (a.text ?? "").split("\n");
    return lines
      .map((l, i) => `<text x="${f2(a.x)}" y="${f2(a.y + i * size * 1.2)}" font-family="${esc(fontFamily)}" font-weight="${a.bold ? 700 : 400}" font-size="${f2(size)}" fill="${esc(color)}" data-role="annotation" data-ann="${esc(a.id)}">${esc(l)}</text>`)
      .join("");
  }
  const w = a.width ?? 0.75;
  if (a.kind === "shape") {
    const tag = ` data-role="annotation" data-ann="${esc(a.id)}"`;
    const open = isOpenShape(a.shape);
    let out = `<path d="${shapePath(a)}" fill="${open ? "none" : esc(a.fillColor ?? "none")}" stroke="${esc(color)}" stroke-width="${f2(w)}" stroke-linejoin="${open ? "miter" : "round"}"${dashArray(a.dash, w)}${tag}/>`;
    if (a.text && !open) {
      const size = a.fontSize ?? 7;
      const lines = a.text.split("\n");
      const b = shapeBox(a);
      // Centred in the box; 0.35 em puts the middle of a line of text on the centre.
      const y0 = b.y + b.h / 2 - ((lines.length - 1) * size * 1.2) / 2 + size * 0.35;
      out += lines.map((l, i) => `<text x="${f2(b.x + b.w / 2)}" y="${f2(y0 + i * size * 1.2)}" text-anchor="middle" font-family="${esc(fontFamily)}" font-weight="${a.bold ? 700 : 400}" font-size="${f2(size)}" fill="${esc(color)}"${tag}>${esc(l)}</text>`).join("");
    }
    return out;
  }
  const x2 = a.x2 ?? a.x + 30;
  const y2 = a.y2 ?? a.y;
  const ang = Math.atan2(y2 - a.y, x2 - a.x);
  const head = a.kind === "arrow" ? Math.max(3, w * 5) : 0;
  // Stop the shaft at the base of the head so the tip stays sharp.
  const ex = x2 - Math.cos(ang) * head * 0.8;
  const ey = y2 - Math.sin(ang) * head * 0.8;
  const both = head > 0 && a.bothEnds;
  const sx = both ? a.x + Math.cos(ang) * head * 0.8 : a.x;
  const sy = both ? a.y + Math.sin(ang) * head * 0.8 : a.y;
  let out = `<line x1="${f2(sx)}" y1="${f2(sy)}" x2="${f2(ex)}" y2="${f2(ey)}" stroke="${esc(color)}" stroke-width="${f2(w)}"${dashArray(a.dash, w)} data-role="annotation" data-ann="${esc(a.id)}"/>`;
  const headAt = (x: number, y: number, dir: number) => {
    const s = head * 0.45;
    const bx = x - Math.cos(dir) * head;
    const by = y - Math.sin(dir) * head;
    const p1 = [bx + Math.sin(dir) * s, by - Math.cos(dir) * s];
    const p2 = [bx - Math.sin(dir) * s, by + Math.cos(dir) * s];
    return `<path d="M${f2(x)},${f2(y)}L${f2(p1[0])},${f2(p1[1])}L${f2(p2[0])},${f2(p2[1])}Z" fill="${esc(color)}" stroke="none" data-role="annotation" data-ann="${esc(a.id)}"/>`;
  };
  if (head) out += headAt(x2, y2, ang);
  if (both) out += headAt(a.x, a.y, ang + Math.PI);
  return out;
}

/** Title (draggable), annotations and panel letter: everything drawn last, on top. */
function drawOverlays(svg: Svg, spec: GraphSpec, style: GraphStyle, plot: Rect, layout: Pick<Layout, "title" | "annotations">) {
  const fs = spec.fontSize;
  if (spec.title) {
    const size = within(fs * 1.15, style, fs);
    const dx = spec.titleOffset?.dx ?? 0;
    const dy = spec.titleOffset?.dy ?? 0;
    const cx = plot.x + plot.w / 2 + dx;
    const by = style.margin + fs + dy;
    svg.text(cx, by, spec.title, size, "middle", ` data-role="title"`);
    const w = textWidth(spec.title, size);
    layout.title = { x: cx - w / 2, y: by - size * 0.85, w, h: size * 1.1 };
  }
  for (const a of spec.annotations ?? []) {
    svg.raw(annotationSvg(a, style.fontFamily));
    layout.annotations.push({ id: a.id, bounds: annotationBounds(a) });
  }
  drawPanelLabel(svg, spec, style);
}

/** The break of a two-segment axis, if the scale has one. */
const scaleBreak = (s: Scale): ScaleBreak | undefined => (s as Scale & { brk?: ScaleBreak }).brk;

/** Blanks the band between the two segments of a broken Y axis, so bars and lines show the break too. */
function drawGapBand(svg: Svg, scale: Scale, plot: Rect) {
  const b = scaleBreak(scale);
  if (!b) return;
  const [yTop, yBot] = gapEnds(b, plot);
  svg.rect(plot.x + 0.01, yTop, plot.w + 1, yBot - yTop, "#ffffff", "none", 0, ` data-role="axis-gap"`);
}

/**
 * Inner edges of the gap. Each axis segment runs a little past its last tick into the gap,
 * so the break marks sit in open space and never on a tick or its label.
 */
function gapEnds(b: ScaleBreak, plot: Rect): [number, number] {
  const top = plot.y + plot.h * (1 - b.t1);
  const bot = plot.y + plot.h * (1 - b.t0);
  const pad = (bot - top) * 0.32;
  return [top + pad, bot - pad];
}

function drawYAxis(svg: Svg, scale: Scale, plot: Rect, spec: GraphSpec, style: GraphStyle) {
  const fs = spec.fontSize;
  const tickSize = tickFont(spec.yAxis, style, fs);
  const x = plot.x;
  const lw = style.axisLineWidth;
  svg.raw(`<g data-role="yaxis">`);
  const b = scaleBreak(scale);
  if (b) {
    const [yTop, yBot] = gapEnds(b, plot);
    svg.line(x, plot.y, x, yTop, "#000000", lw);
    svg.line(x, yBot, x, plot.y + plot.h, "#000000", lw);
    const gs = spec.yAxis.gap?.style;
    if (gs === "slash" || gs === "backslash") {
      // Short slanted marks across the axis at both ends of the gap.
      const d = Math.min(Math.max(2.5, fs * 0.4), (yBot - yTop) * 1.2);
      const k = gs === "slash" ? 1 : -1;
      for (const y of [yTop, yBot]) svg.line(x - d, y + k * d * 0.5, x + d, y - k * d * 0.5, "#000000", lw, ` data-role="axis-break"`);
    }
  } else svg.line(x, plot.y, x, plot.y + plot.h, "#000000", lw);
  const tl = style.tickDirection === "out" ? -tickLen(spec.yAxis, style) : tickLen(spec.yAxis, style);
  let labelW = 0;
  for (const t of scale.minor ?? []) {
    const y = plot.y + plot.h * (1 - scale.norm(t));
    svg.line(x, y, x + tl * 0.55, y, "#000000", lw, ` data-role="minor-tick"`);
  }
  for (const t of scale.ticks) {
    const y = plot.y + plot.h * (1 - scale.norm(t));
    svg.line(x, y, x + tl, y, "#000000", lw);
    const label = scale.format(t);
    labelW = Math.max(labelW, tickLabelWidth(label, tickSize));
    // Labels on either side of a narrow gap are pushed apart so they do not touch.
    let nudge = 0;
    if (b) {
      const push = Math.max(0, (tickSize * 1.05 - plot.h * (b.t1 - b.t0)) / 2);
      if (Math.abs(t - b.from) < 1e-9) nudge = push;
      else if (Math.abs(t - b.to) < 1e-9) nudge = -push;
    }
    drawTickLabel(svg, x - Math.max(0, -tl) - style.tickLabelGap, y + nudge + tickSize * 0.35, label, tickSize, "end");
  }
  if (spec.yAxis.title) {
    const tx = x - Math.max(0, -tl) - style.tickLabelGap - labelW - style.axisTitleGap;
    const ty = plot.y + plot.h / 2;
    svg.text(tx, ty, spec.yAxis.title, fs, "middle", ` transform="rotate(-90 ${f2(tx)} ${f2(ty)})"`);
  }
  svg.raw(`</g>`);
}

/** `categories`: for grouped graphs, the X axis labels; each holds an equal run of the table's columns. */
function renderColumn(spec: GraphSpec, table: ColumnTable, extras: RenderExtras, categories?: string[]): Rendered {
  const style = extras.style ?? styleFor(spec.styleName);
  const fs = spec.fontSize;
  const tickSize = fs * style.tickLabelScale;
  const cols = table.columns;
  const n = Math.max(1, cols.length);
  // Groups per category, and so the number of colours: all of them unless the graph is grouped.
  const per = categories ? Math.max(1, cols.length / categories.length) : n;
  const stats = cols.map((c) => ({ ...errorRange(c.values, spec.errorBars), d: describe(c.values) }));
  let lo = Infinity;
  let hi = -Infinity;
  cols.forEach((c, i) => {
    const s = stats[i];
    // An empty group has no mean or range to fit on the axis.
    if (!s.n) return;
    if (spec.kind === "box") {
      lo = Math.min(lo, s.d.min);
      hi = Math.max(hi, s.d.max);
    } else if (spec.kind === "violin") {
      const k = violinShape(c.values);
      if (k) {
        lo = Math.min(lo, k.lo);
        hi = Math.max(hi, k.hi);
      }
    } else {
      lo = Math.min(lo, s.lo, s.center);
      hi = Math.max(hi, s.hi, s.center);
    }
    if (spec.showPoints || spec.kind === "scatter") {
      for (const v of c.values) if (typeof v === "number") {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
  });
  if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
  const logY = spec.yAxis.scale !== "linear";
  if (logY && lo <= 0) {
    // Zero and negative values cannot be on the axis: start from the smallest value above zero.
    const above = [...cols.flatMap((c) => c.values), ...stats.map((s) => s.center)].filter((v): v is number => typeof v === "number" && v > 0);
    lo = above.length ? Math.min(...above) : 1;
    if (!(hi > 0)) hi = lo;
  }
  const brackets = spec.showBrackets ? extras.brackets ?? [] : [];
  // Leave room for significance brackets above the data when the Y range is automatic.
  const bracketRows = brackets.length;
  const dataHi = hi;
  if (bracketRows && spec.yAxis.max === null && spec.yAxis.scale === "linear") hi = hi + (hi - Math.min(lo, 0)) * 0.1 * bracketRows;
  // Room for the numbers printed above each group.
  if (spec.valueLabels?.show && spec.yAxis.max === null && spec.yAxis.scale === "linear") hi = hi + (hi - Math.min(lo, 0)) * (spec.valueLabels.angle ? 0.15 : 0.08);
  // On a log axis, reserve the share of the axis length that the bracket rows and numbers take up.
  if (logY && spec.yAxis.max === null) {
    const rows = bracketRows ? ((bracketRows + 0.8) * fs * 1.35) / spec.plotHeight : 0;
    const numbers = spec.valueLabels?.show ? (spec.valueLabels.angle ? 0.15 : 0.08) : 0;
    const share = Math.min(0.6, rows + numbers);
    if (share > 0) hi *= Math.pow(Math.max(hi / lo, 2), share / (1 - share));
  }
  const yScale = makeScale(spec.yAxis, lo, hi, spec.yAxis.scale === "linear" && lo >= 0, true, spec.kind === "bar");

  // Horizontal layout.
  const labels = categories ?? cols.map((c) => c.name);
  const labelSlot = spec.plotWidth / Math.max(1, labels.length);
  const slot = categories ? (labelSlot * CLUSTER) / per : labelSlot;
  /** Centre of a group, measured from the left end of the X axis. */
  const centre = (i: number) => (categories ? labelSlot * (Math.floor(i / per) + (1 - CLUSTER) / 2) + slot * ((i % per) + 0.5) : slot * (i + 0.5));
  const xTick = tickFont(spec.xAxis, style, fs);
  const maxLabel = Math.max(0, ...labels.map((l) => textWidth(l, xTick)));
  const want = spec.xAxis.labelAngle ?? "auto";
  const angle = want === "auto" ? (maxLabel > labelSlot * 0.95 ? 45 : 0) : want;
  const labelBlock = angle === 45 ? maxLabel * Math.SQRT1_2 + xTick * 0.7 : angle === 90 ? maxLabel + xTick * 0.3 : xTick;
  const left = style.margin + yAxisWidth(yScale, style, spec);
  const colorOf = (i: number) => seriesColor(spec.palette, i % per, per, spec.series[cols[i].id]?.color);
  const legend = planLegend(
    spec,
    style,
    cols.slice(0, per).map((c, i) => {
      const f = spec.series[c.id];
      return { id: c.id, name: c.name, fill: spec.kind === "scatter" ? f?.pointColor ?? colorOf(i) : colorOf(i), mark: spec.kind === "scatter" ? f?.symbol ?? "circle" : "swatch" };
    }),
    !!categories && per > 1,
  );
  const top = topMargin(spec, style, fs) + (legend?.top ?? 0);
  const plot: Rect = { x: left, y: top, w: spec.plotWidth, h: spec.plotHeight };
  const xTitleH = spec.xAxis.title ? style.axisTitleGap + fs : 0;
  const [width, height] = withLegend(left + plot.w + style.margin + fs * 0.3, top + plot.h + style.tickLabelGap + fs * 0.2 + labelBlock + xTitleH + style.margin, legend, plot, style.margin);

  const svg = new Svg(style);
  const Y = (v: number) => plot.y + plot.h * (1 - yScale.norm(v));
  const clampY = (v: number) => Math.min(plot.y + plot.h, Math.max(plot.y, Y(v)));
  const pal = palette(spec.palette);
  const lw = spec.lineWidth;
  const groups: Layout["groups"] = [];
  const vl = { ...DEFAULT_VALUE_LABELS, ...spec.valueLabels };
  vl.decimals = Math.max(0, Math.min(6, Math.round(Number(vl.decimals)) || 0));
  if (![0, 45, 90].includes(vl.angle)) vl.angle = 0;

  const refs: Layout["refLines"] = [];
  drawRefLines(svg, spec.yAxis, "y", Y, plot, fs, style, refs);

  cols.forEach((c, i) => {
    const cx = plot.x + centre(i);
    const half = (slot * spec.barWidth) / 2;
    const color = colorOf(i);
    const s = stats[i];
    const sym = spec.series[c.id]?.symbol ?? "circle";
    let topY = plot.y + plot.h;
    let bottomY = plot.y + plot.h;
    svg.raw(`<g data-role="series" data-series="${esc(c.id)}">`);
    const base = yScale.log ? yScale.min : Math.max(yScale.min, Math.min(0, yScale.max));
    const errCap = half * style.capFraction;
    const drawErr = (both: boolean) => {
      if (spec.errorBars === "none" || s.n < 2) return;
      const yHi = clampY(s.hi);
      const yLo = clampY(s.lo);
      const yC = clampY(s.center);
      const up = s.center >= base;
      if (both || up) {
        svg.line(cx, yC, cx, yHi, "#000000", style.errorBarWidth);
        svg.line(cx - errCap, yHi, cx + errCap, yHi, "#000000", style.errorBarWidth);
      }
      if (both || !up) {
        svg.line(cx, yC, cx, yLo, "#000000", style.errorBarWidth);
        svg.line(cx - errCap, yLo, cx + errCap, yLo, "#000000", style.errorBarWidth);
      }
      topY = Math.min(topY, yHi);
    };
    if (spec.kind === "bar" && s.n > 0) {
      const y0 = clampY(base);
      const y1 = clampY(s.center);
      svg.rect(cx - half, Math.min(y0, y1), 2 * half, Math.abs(y1 - y0), color, pal.stroke, lw, ` data-role="bar"`);
      topY = Math.min(y0, y1);
      bottomY = Math.max(y0, y1);
      drawErr(false);
    }
    if (spec.kind === "box" && s.n > 0) {
      const d = s.d;
      const yq1 = clampY(d.q1);
      const yq3 = clampY(d.q3);
      svg.line(cx, clampY(d.max), cx, yq3, "#000000", lw);
      svg.line(cx, yq1, cx, clampY(d.min), "#000000", lw);
      svg.line(cx - errCap, clampY(d.max), cx + errCap, clampY(d.max), "#000000", lw);
      svg.line(cx - errCap, clampY(d.min), cx + errCap, clampY(d.min), "#000000", lw);
      svg.rect(cx - half, yq3, 2 * half, yq1 - yq3, color, pal.stroke, lw, ` data-role="box"`);
      svg.line(cx - half, clampY(d.median), cx + half, clampY(d.median), "#000000", lw * 1.5);
      topY = clampY(d.max);
      bottomY = clampY(d.min);
    }
    if (spec.kind === "violin" && s.n > 1) {
      const k = violinShape(c.values);
      if (k) {
        const right = k.ys.map((y, j) => `${f2(cx + half * k.dens[j])},${f2(clampY(y))}`);
        const left = k.ys.map((y, j) => `${f2(cx - half * k.dens[j])},${f2(clampY(y))}`).reverse();
        svg.path(`M${right.join("L")}L${left.join("L")}Z`, color, pal.stroke, lw, ` data-role="violin"`);
        const d = s.d;
        const at = (v: number) => half * k.densAt(v);
        svg.line(cx - at(d.median), clampY(d.median), cx + at(d.median), clampY(d.median), "#000000", lw * 1.5, ` data-role="meanline"`);
        for (const q of [d.q1, d.q3]) svg.line(cx - at(q), clampY(q), cx + at(q), clampY(q), "#000000", lw, ` stroke-dasharray="${f2(lw * 3 + 1)} ${f2(lw * 2 + 1)}"`);
        topY = clampY(k.hi);
        bottomY = clampY(k.lo);
      }
    }
    if (spec.kind === "scatter" || spec.showPoints) {
      const vals = c.values.filter((v): v is number => typeof v === "number");
      const ys = vals.map(Y);
      const offs = swarm(ys, spec.symbolSize, categories ? Math.max(half, slot / 2 - spec.symbolSize / 2) : Math.max(half, spec.symbolSize));
      // On bars and boxes, points are white with a black outline so they show on any fill color.
      const fill = spec.series[c.id]?.pointColor ?? (spec.kind === "scatter" ? color : "#ffffff");
      const stroke = "#000000";
      vals.forEach((_, k) => {
        if (ys[k] < plot.y - 0.5 || ys[k] > plot.y + plot.h + 0.5) return;
        svg.symbol(sym, cx + offs[k], ys[k], spec.symbolSize, fill, stroke, ` data-role="point"`);
        topY = Math.min(topY, ys[k] - spec.symbolSize / 2);
        bottomY = Math.max(bottomY, ys[k] + spec.symbolSize / 2);
      });
    }
    if (spec.kind === "scatter" && s.n > 0) {
      svg.line(cx - half, clampY(s.center), cx + half, clampY(s.center), "#000000", lw * 1.5, ` data-role="meanline"`);
      drawErr(true);
      topY = Math.min(topY, clampY(s.hi));
      bottomY = Math.max(bottomY, clampY(s.lo));
    }
    // The group's value printed above everything drawn for it.
    if (vl.show && s.n > 0 && spec.kind !== "heatmap") {
      const v = spec.kind === "box" || spec.kind === "violin" ? s.d.median : s.center;
      const size = vl.fontSize && vl.fontSize > 0 ? vl.fontSize : tickSize;
      const label = Number.isFinite(v) ? v.toFixed(vl.decimals) : "";
      const w = textWidth(label, size);
      const y = Math.min(topY, clampY(v)) - size * 0.35;
      if (vl.angle === 0) {
        svg.text(cx, y, label, size, "middle", ` data-role="value-label"`);
        topY = y - size * 0.9;
      } else {
        svg.text(cx + size * 0.3, y, label, size, "start", ` transform="rotate(-${vl.angle} ${f2(cx + size * 0.3)} ${f2(y)})" data-role="value-label"`);
        topY = y - (vl.angle === 90 ? w : w * Math.SQRT1_2 + size * 0.5);
      }
    }
    svg.raw(`</g>`);
    const bx = Math.min(cx - half, cx - spec.symbolSize);
    groups.push({ seriesId: c.id, cx, halfWidth: half, bounds: { x: bx, y: topY, w: 2 * (cx - bx), h: Math.max(4, bottomY - topY) } });
  });

  // Significance brackets, stacked from shortest to longest. A bracket sits above every
  // group it spans (points, bars and error bars) and above any bracket it overlaps; brackets
  // that do not overlap share a tier unless their labels would touch.
  let sepTop = plot.y;
  if (brackets.length) {
    const sorted = [...brackets].sort((p, q) => Math.abs(p.b - p.a) - Math.abs(q.b - q.a) || Math.min(p.a, p.b) - Math.min(q.a, q.b));
    const rowH = fs * 1.35;
    const clear = fs * 0.45;
    const used: { lo: number; hi: number; y: number; x0: number; x1: number }[] = [];
    for (const br of sorted) {
      const i0 = Math.min(br.a, br.b);
      const i1 = Math.max(br.a, br.b);
      const x0 = plot.x + centre(i0);
      const x1 = plot.x + centre(i1);
      const text = bracketText(br, spec.bracketLabel);
      const isStars = /^[*]+$/.test(text) || text === "ns";
      const size = within(isStars && text !== "ns" ? fs * 1.05 : tickSize * 0.9, style, fs);
      const tw = textWidth(text, size) + fs * 0.4;
      const lx0 = Math.min(x0, (x0 + x1) / 2 - tw / 2);
      const lx1 = Math.max(x1, (x0 + x1) / 2 + tw / 2);
      let y = Math.min(Y(dataHi) - clear, ...groups.slice(i0, i1 + 1).map((g) => g.bounds.y - clear));
      // Raise until it clears every bracket it overlaps (by span or by label).
      for (let guard = 0; guard < 50; guard++) {
        const hit = used.find((u) => Math.abs(u.y - y) < rowH && !(lx1 < u.x0 || lx0 > u.x1 || (i1 < u.lo || i0 > u.hi ? lx1 <= u.x0 || lx0 >= u.x1 : false)));
        const below = used.find((u) => !(i1 < u.lo || i0 > u.hi) && u.y - y < rowH && u.y >= y - rowH);
        const h = hit ?? below;
        if (!h) break;
        y = h.y - rowH;
      }
      svg.raw(`<g data-role="bracket">`);
      svg.path(`M${f2(x0)},${f2(y + style.bracketTick)}L${f2(x0)},${f2(y)}L${f2(x1)},${f2(y)}L${f2(x1)},${f2(y + style.bracketTick)}`, "none", "#000000", style.bracketLineWidth);
      svg.text((x0 + x1) / 2, y - fs * 0.18, text, size, "middle");
      svg.raw(`</g>`);
      used.push({ lo: i0, hi: i1, y, x0: lx0, x1: lx1 });
      sepTop = Math.max(sepTop, y + style.bracketTick + fs * 0.3);
    }
  }

  // Axes.
  // Control separator: inside the axes (from the X axis line up to the top of the plot),
  // stopping below significance brackets unless set to run the full height.
  const separators: NonNullable<Layout["separators"]> = [];
  if (spec.controlSeparator && table.controlId) {
    const ci = cols.findIndex((c) => c.id === table.controlId);
    if (ci >= 0) {
      const sp = { ...DEFAULT_SEPARATOR, ...spec.separator };
      const w = sp.width && sp.width > 0 ? Math.min(5, sp.width) : style.axisLineWidth;
      const color = /^#[0-9a-fA-F]{3,8}$/.test(sp.color) ? sp.color : "#000000";
      const axisY = yScale.log || yScale.min >= 0 || yScale.max <= 0 ? plot.y + plot.h : Y(0);
      const y1 = Math.min(axisY, sp.belowBrackets ? Math.max(plot.y, sepTop) : plot.y);
      const xs: number[] = [];
      if (ci < n - 1) xs.push(plot.x + slot * (ci + 1));
      if (ci > 0) xs.push(plot.x + slot * ci);
      for (const x of xs) {
        svg.line(x, y1, x, axisY, color, w, `${dashArray(sp.dash, w)}${sp.dash === "dotted" ? "" : ` stroke-linecap="butt"`} data-role="separator"`);
        separators.push({ x, y1, y2: axisY });
      }
    }
  }

  drawGapBand(svg, yScale, plot);
  drawYAxis(svg, yScale, plot, spec, style);
  svg.raw(`<g data-role="xaxis">`);
  const xAxisY = yScale.log || yScale.min >= 0 || yScale.max <= 0 ? plot.y + plot.h : Y(0);
  svg.line(plot.x, xAxisY, plot.x + plot.w, xAxisY, "#000000", style.axisLineWidth);
  const ly = plot.y + plot.h + style.tickLabelGap + fs * 0.2;
  labels.forEach((l, i) => {
    const cx = plot.x + labelSlot * (i + 0.5);
    if (angle === 45) {
      const ax = cx + xTick * 0.35;
      const ay = ly + xTick * 0.45;
      svg.text(ax, ay, l, xTick, "end", ` transform="rotate(-45 ${f2(ax)} ${f2(ay)})"`);
    } else if (angle === 90) {
      const ax = cx + xTick * 0.35;
      const ay = ly;
      svg.text(ax, ay, l, xTick, "end", ` transform="rotate(-90 ${f2(ax)} ${f2(ay)})"`);
    } else svg.text(cx, ly + xTick * 0.8, l, xTick, "middle");
  });
  if (spec.xAxis.title) svg.text(plot.x + plot.w / 2, ly + labelBlock + style.axisTitleGap + fs * 0.8, spec.xAxis.title, fs, "middle");
  svg.raw(`</g>`);

  const legendBox = legend?.draw(svg, plot);
  const over: Pick<Layout, "title" | "annotations"> = { annotations: [] };
  drawOverlays(svg, spec, style, plot, over);
  return finish(svg, width, height, {
    ...over,
    legend: legendBox,
    refLines: refs,
    separators,
    width,
    height,
    plot,
    slot,
    groups,
    yAxis: { min: yScale.min, max: yScale.max, log: yScale.log, gap: scaleBreak(yScale), region: { x: style.margin, y: plot.y, w: plot.x - style.margin, h: plot.h } },
    xAxis: null,
  });
}

/** Kernel density outline for a violin: Gaussian kernel, Silverman's bandwidth, trimmed 3 bandwidths past the data. */
export function violinShape(values: Cell[]) {
  const v = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length < 2) return null;
  const n = v.length;
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const iqr = v[Math.floor(0.75 * (n - 1))] - v[Math.floor(0.25 * (n - 1))];
  const spread = Math.min(sd, iqr > 0 ? iqr / 1.34 : sd) || sd || Math.abs(mean) * 0.1 || 1;
  const bw = 0.9 * spread * Math.pow(n, -0.2);
  const lo = v[0] - bw;
  const hi = v[n - 1] + bw;
  const kde = (x: number) => v.reduce((a, xi) => a + Math.exp(-0.5 * ((x - xi) / bw) ** 2), 0);
  const ys = Array.from({ length: 41 }, (_, i) => lo + ((hi - lo) * i) / 40);
  const raw = ys.map(kde);
  const peak = Math.max(...raw);
  return { lo, hi, ys, dens: raw.map((d) => d / peak), densAt: (x: number) => kde(x) / peak };
}

/** The number shown on a heat map cell's second line, or null when it cannot be computed. */
export function heatSecond(table: ColumnTable, mode: HeatmapOptions["second"], r: number, c: number): number | null {
  const val = (rr: number, cc: number) => {
    const x = table.columns[cc]?.values[rr];
    return typeof x === "number" && Number.isFinite(x) ? x : null;
  };
  const v = val(r, c);
  if (v === null || mode === "none") return null;
  const nRows = Math.max(0, ...table.columns.map((col) => col.values.length));
  const sum = (cells: (number | null)[]) => cells.reduce<number>((a, b) => a + (b ?? 0), 0);
  if (mode === "pctRow") {
    const t = sum(table.columns.map((_, cc) => val(r, cc)));
    return t ? (100 * v) / t : null;
  }
  if (mode === "pctCol") {
    const t = sum(Array.from({ length: nRows }, (_, rr) => val(rr, c)));
    return t ? (100 * v) / t : null;
  }
  if (mode === "pctTotal") {
    const t = sum(table.columns.flatMap((_, cc) => Array.from({ length: nRows }, (_, rr) => val(rr, cc))));
    return t ? (100 * v) / t : null;
  }
  if (mode === "foldControl") {
    const ci = table.columns.findIndex((col) => col.id === table.controlId);
    const ref = ci >= 0 ? val(r, ci) : null;
    return ref ? v / ref : null;
  }
  const ref = val(0, c);
  return ref ? v / ref : null;
}

const fmtNum = (x: number, d: number) => {
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e5 || a < Math.pow(10, -d))) return x.toExponential(Math.max(0, Math.min(2, d)));
  return x.toFixed(d);
};

/** Relative luminance, to choose black or white cell text. */
function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((u) => (u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function renderHeatmap(spec: GraphSpec, table: ColumnTable, extras: RenderExtras): Rendered {
  const style = extras.style ?? styleFor(spec.styleName);
  const fs = spec.fontSize;
  const tick = tickFont(spec.xAxis, style, fs);
  const opt = { ...DEFAULT_HEATMAP, ...spec.heatmap };
  opt.decimals = Math.max(0, Math.min(6, Math.round(Number(opt.decimals)) || 0));
  if (!["none", "pctRow", "pctCol", "pctTotal", "foldControl", "foldFirstRow"].includes(opt.second)) opt.second = "none";
  const cols = table.columns;
  const nCols = Math.max(1, cols.length);
  const nRows = Math.max(1, ...cols.map((c) => c.values.length), table.rowNames?.length ?? 0);
  // Trim trailing rows that are empty everywhere.
  let rows = nRows;
  while (rows > 1 && cols.every((c) => typeof c.values[rows - 1] !== "number") && !table.rowNames?.[rows - 1]) rows--;
  const rowNames = Array.from({ length: rows }, (_, r) => table.rowNames?.[r] || String(r + 1));
  const cell = (r: number, c: number) => {
    const x = cols[c]?.values[r];
    return typeof x === "number" && Number.isFinite(x) ? x : null;
  };
  const colorValue = (r: number, c: number) => (opt.colorBy === "second" && opt.second !== "none" ? heatSecond(table, opt.second, r, c) : cell(r, c));
  let lo = Infinity;
  let hi = -Infinity;
  for (let r = 0; r < rows; r++) for (let c = 0; c < nCols; c++) {
    const v = colorValue(r, c);
    if (v !== null) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  }
  if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
  if (opt.min !== null && Number.isFinite(opt.min)) lo = opt.min;
  if (opt.max !== null && Number.isFinite(opt.max)) hi = opt.max;
  if (hi === lo) hi = lo + 1;
  const pal = palette(spec.palette);
  const stops = pal.stops ?? PALETTES[0].stops!;

  const cw = spec.plotWidth / nCols;
  const ch = spec.plotHeight / rows;
  const rowLabelW = Math.max(0, ...rowNames.map((n) => textWidth(n, tick)));
  const colLabels = cols.map((c) => c.name);
  const maxCol = Math.max(0, ...colLabels.map((l) => textWidth(l, tick)));
  const want = spec.xAxis.labelAngle ?? "auto";
  const angle = want === "auto" ? (maxCol > cw * 0.95 ? 45 : 0) : want;
  const labelBlock = angle === 45 ? maxCol * Math.SQRT1_2 + tick * 0.7 : angle === 90 ? maxCol + tick * 0.3 : tick;
  const yTitleW = spec.yAxis.title ? fs + style.axisTitleGap : 0;
  const left = style.margin + yTitleW + rowLabelW + style.tickLabelGap * 2;
  const top = topMargin({ ...spec, yAxis: { ...spec.yAxis, title: "" } }, style, fs);
  const plot: Rect = { x: left, y: top, w: spec.plotWidth, h: spec.plotHeight };
  const legendW = opt.showLegend ? fs * 1.2 + 4 + Math.max(textWidth(fmtNum(hi, 1), tick), textWidth(fmtNum(lo, 1), tick)) + style.tickLabelGap * 2 + 8 : 0;
  const xTitleH = spec.xAxis.title ? style.axisTitleGap + fs : 0;
  const width = left + plot.w + legendW + style.margin + fs * 0.3;
  const height = top + plot.h + style.tickLabelGap * 2 + labelBlock + xTitleH + style.margin;
  const svg = new Svg(style);
  const groups: Layout["groups"] = [];
  const lines = opt.showValues ? (opt.second !== "none" ? 2 : 1) : opt.second !== "none" ? 1 : 0;
  // Cell text shrinks to fit, but never below the journal's minimum.
  const cellFont = Math.max(style.textRange[0] || 5, Math.min(tick, (ch * 0.8) / Math.max(1, lines * 1.15)));
  const fitsText = lines > 0 && ch >= cellFont * lines * 1.05;

  cols.forEach((col, c) => {
    svg.raw(`<g data-role="series" data-series="${esc(col.id)}">`);
    for (let r = 0; r < rows; r++) {
      const x = plot.x + c * cw;
      const y = plot.y + r * ch;
      const v = cell(r, c);
      const cv = colorValue(r, c);
      const fill = cv === null ? "#ffffff" : mapColor(stops, (cv - lo) / (hi - lo));
      svg.rect(x, y, cw, ch, fill, "#ffffff", Math.min(0.5, cw * 0.04), ` data-role="cell"`);
      if (v === null || !fitsText) continue;
      const parts: string[] = [];
      if (opt.showValues) parts.push(fmtNum(v, opt.decimals));
      if (opt.second !== "none") {
        const s2 = heatSecond(table, opt.second, r, c);
        if (s2 !== null) parts.push(opt.second.startsWith("pct") ? `${fmtNum(s2, opt.decimals)}%` : `${fmtNum(s2, Math.max(1, opt.decimals))}×`);
      }
      const ink = luminance(fill) > 0.4 ? "#000000" : "#ffffff";
      const y0 = y + ch / 2 - ((parts.length - 1) * cellFont * 1.15) / 2 + cellFont * 0.35;
      parts.forEach((t, k) => {
        const size = k === 0 ? cellFont : within(cellFont * 0.85, style, fs);
        svg.parts.push(`<text x="${f2(x + cw / 2)}" y="${f2(y0 + k * cellFont * 1.15)}" font-family="${esc(style.fontFamily)}" font-weight="${k === 0 ? style.fontWeight : 400}" font-size="${f2(size)}" text-anchor="middle" fill="${ink}" data-role="cell-text">${esc(t)}</text>`);
      });
    }
    svg.raw(`</g>`);
    groups.push({ seriesId: col.id, cx: plot.x + (c + 0.5) * cw, halfWidth: cw / 2, bounds: { x: plot.x + c * cw, y: plot.y, w: cw, h: plot.h } });
  });

  // Row labels on the left, column labels below.
  svg.raw(`<g data-role="yaxis">`);
  rowNames.forEach((n, r) => svg.text(plot.x - style.tickLabelGap * 2, plot.y + (r + 0.5) * ch + tick * 0.35, n, tick, "end"));
  if (spec.yAxis.title) {
    const tx = style.margin + fs * 0.8;
    const ty = plot.y + plot.h / 2;
    svg.text(tx, ty, spec.yAxis.title, fs, "middle", ` transform="rotate(-90 ${f2(tx)} ${f2(ty)})"`);
  }
  svg.raw(`</g><g data-role="xaxis">`);
  const ly = plot.y + plot.h + style.tickLabelGap * 2;
  colLabels.forEach((l, i) => {
    const cx = plot.x + cw * (i + 0.5);
    if (angle === 45) svg.text(cx + tick * 0.35, ly + tick * 0.45, l, tick, "end", ` transform="rotate(-45 ${f2(cx + tick * 0.35)} ${f2(ly + tick * 0.45)})"`);
    else if (angle === 90) svg.text(cx + tick * 0.35, ly, l, tick, "end", ` transform="rotate(-90 ${f2(cx + tick * 0.35)} ${f2(ly)})"`);
    else svg.text(cx, ly + tick * 0.8, l, tick, "middle");
  });
  if (spec.xAxis.title) svg.text(plot.x + plot.w / 2, ly + labelBlock + style.axisTitleGap + fs * 0.8, spec.xAxis.title, fs, "middle");
  svg.raw(`</g>`);

  // Colour bar legend.
  if (opt.showLegend) {
    const lx = plot.x + plot.w + 8;
    const bw = fs * 1.2;
    const bh = Math.min(plot.h, Math.max(40, plot.h * 0.8));
    const by = plot.y + (plot.h - bh) / 2;
    const id = `hm-${esc(spec.id).replace(/[^a-zA-Z0-9-]/g, "")}`;
    // Top of the bar is the high end of the scale.
    const grad = [...stops].reverse().map((c, i) => `<stop offset="${f2((i / (stops.length - 1)) * 100)}%" stop-color="${esc(c)}"/>`).join("");
    svg.raw(`<g data-role="legend"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${grad}</linearGradient></defs>`);
    svg.rect(lx, by, bw, bh, `url(#${id})`, "#000000", style.axisLineWidth);
    const mid = (lo + hi) / 2;
    [[hi, by], [mid, by + bh / 2], [lo, by + bh]].forEach(([v, y]) => {
      svg.line(lx + bw, y, lx + bw + 2, y, "#000000", style.axisLineWidth);
      svg.text(lx + bw + 2 + style.tickLabelGap, y + tick * 0.35, fmtNum(v, Math.abs(hi - lo) < 10 ? 1 : 0), tick, "start");
    });
    svg.raw(`</g>`);
  }

  const over: Pick<Layout, "title" | "annotations"> = { annotations: [] };
  drawOverlays(svg, spec, style, plot, over);
  return finish(svg, width, height, {
    ...over,
    refLines: [],
    width,
    height,
    plot,
    slot: cw,
    groups,
    yAxis: { min: 0, max: rows, log: false, region: { x: style.margin, y: plot.y, w: plot.x - style.margin, h: plot.h } },
    xAxis: null,
  });
}

function rowStats(table: XYTable, ds: XYTable["datasets"][number], row: number, kind: GraphSpec["errorBars"]) {
  const vals: Cell[] = ds.values.map((col) => col[row] ?? null);
  return { ...errorRange(vals, kind), raw: vals.filter((v): v is number => typeof v === "number") };
}

function renderXY(spec: GraphSpec, table: XYTable, extras: RenderExtras): Rendered {
  const style = extras.style ?? styleFor(spec.styleName);
  const fs = spec.fontSize;
  const xs = table.x;
  let xlo = Infinity;
  let xhi = -Infinity;
  let ylo = Infinity;
  let yhi = -Infinity;
  const showMeans = table.replicates > 1 && spec.errorBars !== "none";
  table.datasets.forEach((ds) => {
    xs.forEach((x, r) => {
      if (typeof x !== "number") return;
      const s = rowStats(table, ds, r, spec.errorBars);
      if (!s.raw.length) return;
      xlo = Math.min(xlo, x);
      xhi = Math.max(xhi, x);
      const vals = showMeans ? [s.lo, s.hi, s.center] : s.raw;
      for (const v of vals) {
        ylo = Math.min(ylo, v);
        yhi = Math.max(yhi, v);
      }
    });
  });
  if (!Number.isFinite(xlo)) [xlo, xhi, ylo, yhi] = [0, 1, 0, 1];
  // Zero and negative values cannot be on a log axis: start from the smallest value above zero.
  const smallestAbove0 = (cells: Cell[]) => cells.reduce<number>((m, v) => (typeof v === "number" && v > 0 && v < m ? v : m), Infinity);
  if (spec.xAxis.scale !== "linear" && xlo <= 0) xlo = smallestAbove0(xs);
  if (spec.yAxis.scale !== "linear" && ylo <= 0) ylo = smallestAbove0(table.datasets.flatMap((d) => d.values.flat()));
  const xScale = makeScale(spec.xAxis, xlo, xhi, false);
  const yScale = makeScale(spec.yAxis, ylo, yhi, spec.yAxis.scale === "linear" && ylo >= 0, true);
  const left = style.margin + yAxisWidth(yScale, style, spec);
  const looks = table.datasets.map((ds, di) => ({
    color: seriesColor(spec.palette, di, table.datasets.length, spec.series[ds.id]?.color),
    sym: spec.series[ds.id]?.symbol ?? (["circle", "square", "triangle", "diamond"] as const)[di % 4],
  }));
  const legend = planLegend(spec, style, table.datasets.map((d, i) => ({ id: d.id, name: d.name, fill: looks[i].color, mark: looks[i].sym })), table.datasets.length > 1);
  const top = topMargin(spec, style, fs) + (legend?.top ?? 0);
  const plot: Rect = { x: left, y: top, w: spec.plotWidth, h: spec.plotHeight };
  const xTickSize = tickFont(spec.xAxis, style, fs);
  const lastTick = xScale.format(xScale.ticks[xScale.ticks.length - 1] ?? 0);
  const xt = spec.xAxis.title || table.xTitle;
  const xTitleH = xt ? style.axisTitleGap + fs : 0;
  const tickOut = style.tickDirection === "out" ? tickLen(spec.xAxis, style) : 0;
  const rightEdge = Math.max(style.margin, tickLabelWidth(lastTick, xTickSize) / 2 + 2);
  const [width, height] = withLegend(left + plot.w + rightEdge, top + plot.h + tickOut + style.tickLabelGap + xTickSize + xTitleH + style.margin, legend, plot, rightEdge + fs * 0.1);
  const svg = new Svg(style);
  const X = (v: number) => plot.x + plot.w * xScale.norm(v);
  const Y = (v: number) => plot.y + plot.h * (1 - yScale.norm(v));
  const inside = (x: number, y: number) => x >= plot.x - 0.5 && x <= plot.x + plot.w + 0.5 && y >= plot.y - 0.5 && y <= plot.y + plot.h + 0.5;
  const groups: Layout["groups"] = [];
  svg.raw(`<defs><clipPath id="plotclip"><rect x="${f2(plot.x)}" y="${f2(plot.y - 1)}" width="${f2(plot.w + 1)}" height="${f2(plot.h + 1)}"/></clipPath></defs>`);

  const refs: Layout["refLines"] = [];
  drawRefLines(svg, spec.yAxis, "y", Y, plot, fs, style, refs);
  drawRefLines(svg, spec.xAxis, "x", X, plot, fs, style, refs);
  table.datasets.forEach((ds, di) => {
    const { color, sym } = looks[di];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    svg.raw(`<g data-role="series" data-series="${esc(ds.id)}">`);
    const fit = extras.fits?.find((f) => f.datasetIndex === di);
    if (fit) {
      const pts: string[] = [];
      let broken = true;
      for (let k = 0; k <= 240; k++) {
        const xv = xScale.value(k / 240);
        const yv = fit.f(xv);
        const py = Y(yv);
        // Where the curve is at or below zero on a log axis there is nothing to draw; start a new piece after it.
        if (!Number.isFinite(py)) {
          broken = true;
          continue;
        }
        pts.push(`${broken ? "M" : "L"}${f2(X(xv))},${f2(py)}`);
        broken = false;
      }
      if (pts.length) svg.path(pts.join(""), "none", color === "#ffffff" ? "#000000" : color, spec.lineWidth * 1.25, ` clip-path="url(#plotclip)" data-role="fit"`);
    }
    xs.forEach((x, r) => {
      if (typeof x !== "number") return;
      const s = rowStats(table, ds, r, spec.errorBars);
      if (!s.raw.length) return;
      const px = X(x);
      const points = showMeans ? [s.center] : s.raw;
      if (showMeans && s.n > 1) {
        const cap = spec.symbolSize * 0.6;
        const yH = Y(s.hi);
        // An error bar that reaches zero or below runs to the bottom of a log axis.
        const yL = Number.isFinite(Y(s.lo)) ? Y(s.lo) : plot.y + plot.h + cap + 2;
        if (inside(px, Y(s.center))) {
          svg.line(px, yL, px, yH, "#000000", style.errorBarWidth, ` clip-path="url(#plotclip)"`);
          svg.line(px - cap, yH, px + cap, yH, "#000000", style.errorBarWidth, ` clip-path="url(#plotclip)"`);
          svg.line(px - cap, yL, px + cap, yL, "#000000", style.errorBarWidth, ` clip-path="url(#plotclip)"`);
        }
        minY = Math.min(minY, yH);
        maxY = Math.max(maxY, Math.min(yL, plot.y + plot.h));
      }
      for (const v of points) {
        const py = Y(v);
        if (!inside(px, py)) continue;
        svg.symbol(sym, px, py, spec.symbolSize, color, "#000000", ` data-role="point"`);
        minX = Math.min(minX, px - spec.symbolSize);
        maxX = Math.max(maxX, px + spec.symbolSize);
        minY = Math.min(minY, py - spec.symbolSize);
        maxY = Math.max(maxY, py + spec.symbolSize);
      }
    });
    svg.raw(`</g>`);
    if (Number.isFinite(minX)) groups.push({ seriesId: ds.id, cx: (minX + maxX) / 2, halfWidth: (maxX - minX) / 2, bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } });
  });

  drawGapBand(svg, yScale, plot);
  drawYAxis(svg, yScale, plot, spec, style);
  // X axis.
  svg.raw(`<g data-role="xaxis">`);
  const yb = plot.y + plot.h;
  svg.line(plot.x, yb, plot.x + plot.w, yb, "#000000", style.axisLineWidth);
  const tl = style.tickDirection === "out" ? tickLen(spec.xAxis, style) : -tickLen(spec.xAxis, style);
  for (const t of xScale.minor ?? []) svg.line(X(t), yb, X(t), yb + tl * 0.55, "#000000", style.axisLineWidth, ` data-role="minor-tick"`);
  for (const t of xScale.ticks) {
    const x = X(t);
    svg.line(x, yb, x, yb + tl, "#000000", style.axisLineWidth);
    drawTickLabel(svg, x, yb + Math.max(0, tl) + style.tickLabelGap + xTickSize * 0.8, xScale.format(t), xTickSize, "middle");
  }
  if (xt) svg.text(plot.x + plot.w / 2, yb + Math.max(0, tl) + style.tickLabelGap + xTickSize + style.axisTitleGap + fs * 0.8, xt, fs, "middle");
  svg.raw(`</g>`);

  const legendBox = legend?.draw(svg, plot);
  const over: Pick<Layout, "title" | "annotations"> = { annotations: [] };
  drawOverlays(svg, spec, style, plot, over);
  return finish(svg, width, height, {
    ...over,
    legend: legendBox,
    refLines: refs,
    width,
    height,
    plot,
    slot: 0,
    groups,
    yAxis: { min: yScale.min, max: yScale.max, log: yScale.log, gap: scaleBreak(yScale), region: { x: style.margin, y: plot.y, w: plot.x - style.margin, h: plot.h } },
    xAxis: { min: xScale.min, max: xScale.max, log: xScale.log, region: { x: plot.x, y: plot.y + plot.h, w: plot.w, h: height - plot.y - plot.h } },
  });
}

/** Room above the plot: graph title, panel letter, and any part of a long Y title that overhangs the plot. */
function topMargin(spec: GraphSpec, style: GraphStyle, fs: number): number {
  const overhang = spec.yAxis.title ? Math.max(0, (textWidth(spec.yAxis.title, fs) - spec.plotHeight) / 2) : 0;
  const letter = spec.panelLabel?.trim() ? style.panelLabelSize * 1.2 : 0;
  return style.margin + (spec.title ? fs * 1.6 : 0) + letter + Math.max(fs * 0.3, overhang + fs * 0.2);
}

/** Draws the panel letter at the top left, in bold, in the preset's case and size. */
function drawPanelLabel(svg: Svg, spec: GraphSpec, style: GraphStyle) {
  const raw = (spec.panelLabel ?? "").trim();
  if (!raw) return;
  const label = style.panelLabelUpper ? raw.toUpperCase() : raw.toLowerCase();
  svg.text(style.margin * 0.5, style.margin * 0.5 + style.panelLabelSize * 0.8, label, style.panelLabelSize, "start", ` font-weight="700" data-role="panel-label"`);
}

function finish(svg: Svg, width: number, height: number, layout: Layout): Rendered {
  // Not rounded to whole points, so a graph set to a size in millimetres exports at that size.
  const w = Math.round(width * 1000) / 1000;
  const h = Math.round(height * 1000) / 1000;
  layout.width = w;
  layout.height = h;
  const out =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}pt" height="${h}pt" viewBox="0 0 ${w} ${h}">` +
    `<rect x="0" y="0" width="${w}" height="${h}" fill="#ffffff" data-role="background"/>` +
    svg.parts.join("") +
    `</svg>`;
  return { svg: out, layout };
}
