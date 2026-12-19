import { describe } from "@graphling/stats";
import type { Annotation, AxisSpec, Cell, ColumnTable, DataTable, GraphSpec, LineDash, XYTable } from "./model";
import { linearScale, logScale, type Scale } from "./scale";
import { palette, seriesColor, styleFor, textWidth, type GraphStyle } from "./style";

export interface Bracket {
  /** Group indexes joined by the bracket. */
  a: number;
  b: number;
  label: string;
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
  groups: { seriesId: string; cx: number; halfWidth: number; bounds: Rect }[];
  yAxis: { min: number; max: number; log: boolean; region: Rect };
  xAxis: { min: number; max: number; log: boolean; region: Rect } | null;
  /** The graph title's box, when there is a title. */
  title?: Rect;
  /** Reference lines, with their position in graph points, for drag handles. */
  refLines: { id: string; axis: "x" | "y"; pos: number }[];
  /** Bounds of each annotation, for selection and dragging. */
  annotations: { id: string; bounds: Rect }[];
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
    this.parts.push(`<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${esc(stroke)}" stroke-width="${f2(width)}" stroke-linecap="square"${extra}/>`);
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
    const sw = Math.max(0.25, this.style.errorBarWidth * 0.75);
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

export function renderGraph(spec: GraphSpec, table: DataTable, extras: RenderExtras = {}): Rendered {
  return table.kind === "column" ? renderColumn(spec, table, extras) : renderXY(spec, table, extras);
}

function makeScale(axis: GraphSpec["yAxis"], lo: number, hi: number, includeZero: boolean): Scale {
  return axis.scale === "log10" ? logScale(lo, hi, axis.min, axis.max) : linearScale(lo, hi, axis.min, axis.max, includeZero, axis.tickInterval);
}

/** Tick mark length for an axis: its own setting, or the style's default. */
const tickLen = (axis: AxisSpec, style: GraphStyle) => (axis.tickLength != null && axis.tickLength >= 0 ? axis.tickLength : style.tickLength);
/** Tick label size for an axis: its own setting, or the style's default. */
const tickFont = (axis: AxisSpec, style: GraphStyle, fs: number) => (axis.tickLabelSize && axis.tickLabelSize > 0 ? axis.tickLabelSize : fs * style.tickLabelScale);
const dashArray = (d: LineDash | undefined, w: number) => (d === "dashed" ? ` stroke-dasharray="${f2(w * 6 + 2)} ${f2(w * 4 + 1.5)}"` : d === "dotted" ? ` stroke-dasharray="${f2(Math.max(w, 0.4))} ${f2(w * 3 + 1)}" stroke-linecap="round"` : "");

/** Space taken to the left of the plot by the Y axis ticks, labels and title. */
function yAxisWidth(scale: Scale, style: GraphStyle, spec: GraphSpec) {
  const fontSize = spec.fontSize;
  const tickSize = tickFont(spec.yAxis, style, fontSize);
  const labelW = Math.max(...scale.ticks.map((t) => textWidth(scale.format(t), tickSize)), 0);
  return (style.tickDirection === "out" ? tickLen(spec.yAxis, style) : 0) + style.tickLabelGap + labelW + (spec.yAxis.title ? style.axisTitleGap + fontSize : 0);
}

/** Reference lines across the plot at data values on either axis. */
function drawRefLines(svg: Svg, axis: AxisSpec, which: "x" | "y", toPos: (v: number) => number, plot: Rect, fs: number, out: Layout["refLines"]) {
  for (const r of axis.refLines ?? []) {
    if (!Number.isFinite(r.value)) continue;
    const pos = toPos(r.value);
    if (!Number.isFinite(pos)) continue;
    if (which === "y" ? pos < plot.y - 0.5 || pos > plot.y + plot.h + 0.5 : pos < plot.x - 0.5 || pos > plot.x + plot.w + 0.5) continue;
    const extra = `${dashArray(r.dash, r.width)} data-role="refline" data-ref="${esc(r.id)}"`;
    if (which === "y") svg.line(plot.x, pos, plot.x + plot.w, pos, r.color, r.width, extra);
    else svg.line(pos, plot.y, pos, plot.y + plot.h, r.color, r.width, extra);
    if (r.label) {
      if (which === "y") svg.text(plot.x + plot.w - 1, pos - fs * 0.25, r.label, fs * 0.85, "end", ` font-weight="400"`);
      else svg.text(pos + 2, plot.y + fs * 0.9, r.label, fs * 0.85, "start", ` font-weight="400"`);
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
  const x2 = a.x2 ?? a.x + 30;
  const y2 = a.y2 ?? a.y;
  const ang = Math.atan2(y2 - a.y, x2 - a.x);
  const head = a.kind === "arrow" ? Math.max(3, w * 5) : 0;
  // Stop the shaft at the base of the head so the tip stays sharp.
  const ex = x2 - Math.cos(ang) * head * 0.8;
  const ey = y2 - Math.sin(ang) * head * 0.8;
  let out = `<line x1="${f2(a.x)}" y1="${f2(a.y)}" x2="${f2(ex)}" y2="${f2(ey)}" stroke="${esc(color)}" stroke-width="${f2(w)}"${dashArray(a.dash, w)} data-role="annotation" data-ann="${esc(a.id)}"/>`;
  if (head) {
    const s = head * 0.45;
    const bx = x2 - Math.cos(ang) * head;
    const by = y2 - Math.sin(ang) * head;
    const p1 = [bx + Math.sin(ang) * s, by - Math.cos(ang) * s];
    const p2 = [bx - Math.sin(ang) * s, by + Math.cos(ang) * s];
    out += `<path d="M${f2(x2)},${f2(y2)}L${f2(p1[0])},${f2(p1[1])}L${f2(p2[0])},${f2(p2[1])}Z" fill="${esc(color)}" stroke="none" data-role="annotation" data-ann="${esc(a.id)}"/>`;
  }
  return out;
}

/** Title (draggable), annotations and panel letter: everything drawn last, on top. */
function drawOverlays(svg: Svg, spec: GraphSpec, style: GraphStyle, plot: Rect, layout: Pick<Layout, "title" | "annotations">) {
  const fs = spec.fontSize;
  if (spec.title) {
    const size = fs * 1.15;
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

function drawYAxis(svg: Svg, scale: Scale, plot: Rect, spec: GraphSpec, style: GraphStyle) {
  const fs = spec.fontSize;
  const tickSize = tickFont(spec.yAxis, style, fs);
  const x = plot.x;
  const lw = style.axisLineWidth;
  svg.raw(`<g data-role="yaxis">`);
  svg.line(x, plot.y, x, plot.y + plot.h, "#000000", lw);
  const tl = style.tickDirection === "out" ? -tickLen(spec.yAxis, style) : tickLen(spec.yAxis, style);
  let labelW = 0;
  for (const t of scale.ticks) {
    const y = plot.y + plot.h * (1 - scale.norm(t));
    svg.line(x, y, x + tl, y, "#000000", lw);
    const label = scale.format(t);
    labelW = Math.max(labelW, textWidth(label, tickSize));
    svg.text(x - Math.max(0, -tl) - style.tickLabelGap, y + tickSize * 0.35, label, tickSize, "end");
  }
  if (spec.yAxis.title) {
    const tx = x - Math.max(0, -tl) - style.tickLabelGap - labelW - style.axisTitleGap;
    const ty = plot.y + plot.h / 2;
    svg.text(tx, ty, spec.yAxis.title, fs, "middle", ` transform="rotate(-90 ${f2(tx)} ${f2(ty)})"`);
  }
  svg.raw(`</g>`);
}

function renderColumn(spec: GraphSpec, table: ColumnTable, extras: RenderExtras): Rendered {
  const style = extras.style ?? styleFor(spec.styleName);
  const fs = spec.fontSize;
  const tickSize = fs * style.tickLabelScale;
  const cols = table.columns;
  const n = Math.max(1, cols.length);
  const stats = cols.map((c) => ({ ...errorRange(c.values, spec.errorBars), d: describe(c.values) }));
  let lo = Infinity;
  let hi = -Infinity;
  cols.forEach((c, i) => {
    const s = stats[i];
    if (spec.kind === "box") {
      lo = Math.min(lo, s.d.min);
      hi = Math.max(hi, s.d.max);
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
  const brackets = spec.showBrackets ? extras.brackets ?? [] : [];
  // Leave room for significance brackets above the data when the Y range is automatic.
  const bracketRows = brackets.length;
  const dataHi = hi;
  if (bracketRows && spec.yAxis.max === null && spec.yAxis.scale === "linear") hi = hi + (hi - Math.min(lo, 0)) * 0.1 * bracketRows;
  const yScale = makeScale(spec.yAxis, lo, hi, spec.yAxis.scale === "linear" && lo >= 0);

  // Horizontal layout.
  const slot = spec.plotWidth / n;
  const labels = cols.map((c) => c.name);
  const xTick = tickFont(spec.xAxis, style, fs);
  const maxLabel = Math.max(0, ...labels.map((l) => textWidth(l, xTick)));
  const want = spec.xAxis.labelAngle ?? "auto";
  const angle = want === "auto" ? (maxLabel > slot * 0.95 ? 45 : 0) : want;
  const labelBlock = angle === 45 ? maxLabel * Math.SQRT1_2 + xTick * 0.7 : angle === 90 ? maxLabel + xTick * 0.3 : xTick;
  const left = style.margin + yAxisWidth(yScale, style, spec);
  const top = topMargin(spec, style, fs);
  const plot: Rect = { x: left, y: top, w: spec.plotWidth, h: spec.plotHeight };
  const xTitleH = spec.xAxis.title ? style.axisTitleGap + fs : 0;
  const width = left + plot.w + style.margin + fs * 0.3;
  const height = top + plot.h + style.tickLabelGap + fs * 0.2 + labelBlock + xTitleH + style.margin;

  const svg = new Svg(style);
  const Y = (v: number) => plot.y + plot.h * (1 - yScale.norm(v));
  const clampY = (v: number) => Math.min(plot.y + plot.h, Math.max(plot.y, Y(v)));
  const pal = palette(spec.palette);
  const lw = spec.lineWidth;
  const groups: Layout["groups"] = [];

  const refs: Layout["refLines"] = [];
  drawRefLines(svg, spec.yAxis, "y", Y, plot, fs, refs);

  cols.forEach((c, i) => {
    const cx = plot.x + slot * (i + 0.5);
    const half = (slot * spec.barWidth) / 2;
    const color = seriesColor(spec.palette, i, n, spec.series[c.id]?.color);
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
    if (spec.kind === "scatter" || spec.showPoints) {
      const vals = c.values.filter((v): v is number => typeof v === "number");
      const ys = vals.map(Y);
      const offs = swarm(ys, spec.symbolSize, Math.max(half, spec.symbolSize));
      // On bars and boxes, points are white with a black outline so they show on any fill color.
      const fill = spec.kind === "scatter" ? color : "#ffffff";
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
    svg.raw(`</g>`);
    const bx = Math.min(cx - half, cx - spec.symbolSize);
    groups.push({ seriesId: c.id, cx, halfWidth: half, bounds: { x: bx, y: topY, w: 2 * (cx - bx), h: Math.max(4, bottomY - topY) } });
  });

  // Significance brackets, stacked from shortest to longest.
  let sepTop = plot.y;
  if (brackets.length) {
    const sorted = [...brackets].sort((p, q) => Math.abs(p.b - p.a) - Math.abs(q.b - q.a));
    const rowH = fs * 1.35;
    let levelTop = Y(dataHi) - fs * 0.45;
    const used: { lo: number; hi: number; y: number }[] = [];
    for (const br of sorted) {
      const i0 = Math.min(br.a, br.b);
      const i1 = Math.max(br.a, br.b);
      // Place above every group it spans and above any overlapping bracket.
      let y = Math.min(levelTop, ...groups.slice(i0, i1 + 1).map((g) => g.bounds.y - fs * 0.45));
      for (const u of used) if (!(i1 < u.lo || i0 > u.hi)) y = Math.min(y, u.y - rowH);
      const x0 = plot.x + slot * (i0 + 0.5);
      const x1 = plot.x + slot * (i1 + 0.5);
      svg.raw(`<g data-role="bracket">`);
      svg.path(`M${f2(x0)},${f2(y + style.bracketTick)}L${f2(x0)},${f2(y)}L${f2(x1)},${f2(y)}L${f2(x1)},${f2(y + style.bracketTick)}`, "none", "#000000", style.bracketLineWidth);
      svg.text((x0 + x1) / 2, y - fs * 0.18, br.label, br.label.startsWith("*") ? fs * 1.05 : tickSize * 0.9, "middle");
      svg.raw(`</g>`);
      used.push({ lo: i0, hi: i1, y });
      sepTop = Math.max(sepTop, y + style.bracketTick + fs * 0.3);
      levelTop = Math.min(levelTop, y);
    }
  }

  // Axes.
  // Control separator, stopping below any significance brackets.
  if (spec.controlSeparator && table.controlId) {
    const ci = cols.findIndex((c) => c.id === table.controlId);
    if (ci >= 0) {
      const xs: number[] = [];
      if (ci < n - 1) xs.push(plot.x + slot * (ci + 1));
      if (ci > 0) xs.push(plot.x + slot * ci);
      for (const x of xs) svg.line(x, sepTop, x, plot.y + plot.h, "#000000", style.axisLineWidth, ` stroke-dasharray="4 3" data-role="separator"`);
    }
  }

  drawYAxis(svg, yScale, plot, spec, style);
  svg.raw(`<g data-role="xaxis">`);
  const xAxisY = yScale.log || yScale.min >= 0 || yScale.max <= 0 ? plot.y + plot.h : Y(0);
  svg.line(plot.x, xAxisY, plot.x + plot.w, xAxisY, "#000000", style.axisLineWidth);
  const ly = plot.y + plot.h + style.tickLabelGap + fs * 0.2;
  labels.forEach((l, i) => {
    const cx = plot.x + slot * (i + 0.5);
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

  const over: Pick<Layout, "title" | "annotations"> = { annotations: [] };
  drawOverlays(svg, spec, style, plot, over);
  return finish(svg, width, height, {
    ...over,
    refLines: refs,
    width,
    height,
    plot,
    slot,
    groups,
    yAxis: { min: yScale.min, max: yScale.max, log: yScale.log, region: { x: style.margin, y: plot.y, w: plot.x - style.margin, h: plot.h } },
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
  const tickSize = fs * style.tickLabelScale;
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
  const xScale = makeScale(spec.xAxis, xlo, xhi, false);
  const yScale = makeScale(spec.yAxis, ylo, yhi, spec.yAxis.scale === "linear" && ylo >= 0);
  const left = style.margin + yAxisWidth(yScale, style, spec);
  const top = topMargin(spec, style, fs);
  const plot: Rect = { x: left, y: top, w: spec.plotWidth, h: spec.plotHeight };
  const multi = table.datasets.length > 1;
  const legendW = multi ? fs * 1.5 + spec.symbolSize + Math.max(...table.datasets.map((d) => textWidth(d.name, tickSize))) : 0;
  const xTickSize = tickFont(spec.xAxis, style, fs);
  const lastTick = xScale.format(xScale.ticks[xScale.ticks.length - 1] ?? 0);
  const width = left + plot.w + Math.max(style.margin, textWidth(lastTick, xTickSize) / 2 + 2) + legendW;
  const xt = spec.xAxis.title || table.xTitle;
  const xTitleH = xt ? style.axisTitleGap + fs : 0;
  const tickOut = style.tickDirection === "out" ? tickLen(spec.xAxis, style) : 0;
  const height = top + plot.h + tickOut + style.tickLabelGap + xTickSize + xTitleH + style.margin;
  const svg = new Svg(style);
  const X = (v: number) => plot.x + plot.w * xScale.norm(v);
  const Y = (v: number) => plot.y + plot.h * (1 - yScale.norm(v));
  const inside = (x: number, y: number) => x >= plot.x - 0.5 && x <= plot.x + plot.w + 0.5 && y >= plot.y - 0.5 && y <= plot.y + plot.h + 0.5;
  const groups: Layout["groups"] = [];
  svg.raw(`<defs><clipPath id="plotclip"><rect x="${f2(plot.x)}" y="${f2(plot.y - 1)}" width="${f2(plot.w + 1)}" height="${f2(plot.h + 1)}"/></clipPath></defs>`);

  const refs: Layout["refLines"] = [];
  drawRefLines(svg, spec.yAxis, "y", Y, plot, fs, refs);
  drawRefLines(svg, spec.xAxis, "x", X, plot, fs, refs);
  table.datasets.forEach((ds, di) => {
    const color = seriesColor(spec.palette, di, table.datasets.length, spec.series[ds.id]?.color);
    const sym = spec.series[ds.id]?.symbol ?? (["circle", "square", "triangle", "diamond"] as const)[di % 4];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    svg.raw(`<g data-role="series" data-series="${esc(ds.id)}">`);
    const fit = extras.fits?.find((f) => f.datasetIndex === di);
    if (fit) {
      const pts: string[] = [];
      for (let k = 0; k <= 240; k++) {
        const xv = xScale.value(k / 240);
        const yv = fit.f(xv);
        if (!Number.isFinite(yv)) continue;
        pts.push(`${pts.length ? "L" : "M"}${f2(X(xv))},${f2(Y(yv))}`);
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
        const yL = Y(s.lo);
        if (inside(px, Y(s.center))) {
          svg.line(px, yL, px, yH, "#000000", style.errorBarWidth, ` clip-path="url(#plotclip)"`);
          svg.line(px - cap, yH, px + cap, yH, "#000000", style.errorBarWidth, ` clip-path="url(#plotclip)"`);
          svg.line(px - cap, yL, px + cap, yL, "#000000", style.errorBarWidth, ` clip-path="url(#plotclip)"`);
        }
        minY = Math.min(minY, yH);
        maxY = Math.max(maxY, yL);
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
    if (multi) {
      const lx = plot.x + plot.w + fs;
      const ly = plot.y + fs * 0.6 + di * (tickSize * 1.5);
      svg.symbol(sym, lx, ly, spec.symbolSize, color, "#000000");
      svg.text(lx + spec.symbolSize + fs * 0.4, ly + tickSize * 0.35, ds.name, tickSize, "start", ` font-weight="400"`);
    }
  });

  drawYAxis(svg, yScale, plot, spec, style);
  // X axis.
  svg.raw(`<g data-role="xaxis">`);
  const yb = plot.y + plot.h;
  svg.line(plot.x, yb, plot.x + plot.w, yb, "#000000", style.axisLineWidth);
  const tl = style.tickDirection === "out" ? tickLen(spec.xAxis, style) : -tickLen(spec.xAxis, style);
  for (const t of xScale.ticks) {
    const x = X(t);
    svg.line(x, yb, x, yb + tl, "#000000", style.axisLineWidth);
    svg.text(x, yb + Math.max(0, tl) + style.tickLabelGap + xTickSize * 0.8, xScale.format(t), xTickSize, "middle");
  }
  if (xt) svg.text(plot.x + plot.w / 2, yb + Math.max(0, tl) + style.tickLabelGap + xTickSize + style.axisTitleGap + fs * 0.8, xt, fs, "middle");
  svg.raw(`</g>`);

  const over: Pick<Layout, "title" | "annotations"> = { annotations: [] };
  drawOverlays(svg, spec, style, plot, over);
  return finish(svg, width, height, {
    ...over,
    refLines: refs,
    width,
    height,
    plot,
    slot: 0,
    groups,
    yAxis: { min: yScale.min, max: yScale.max, log: yScale.log, region: { x: style.margin, y: plot.y, w: plot.x - style.margin, h: plot.h } },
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
  const w = Math.ceil(width);
  const h = Math.ceil(height);
  layout.width = w;
  layout.height = h;
  const out =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}pt" height="${h}pt" viewBox="0 0 ${w} ${h}">` +
    `<rect x="0" y="0" width="${w}" height="${h}" fill="#ffffff" data-role="background"/>` +
    svg.parts.join("") +
    `</svg>`;
  return { svg: out, layout };
}
