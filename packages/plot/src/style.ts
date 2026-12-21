// The "Classic" graph style.
//
// These numbers are placeholders taken from the open-source ggprism R package
// (theme_prism: bold sans-serif text at 14 pt, 1 pt axis lines, outward ticks,
// no gridlines). They will be replaced by values measured from reference graphs.
// Keep every visual constant here so the calibration touches one file.

import { PT_PER_MM as MM } from "./units";

export interface GraphStyle {
  fontFamily: string;
  fontWeight: number;
  /** Axis title size in points. */
  titleSize: number;
  /** Tick label size relative to the axis title. */
  tickLabelScale: number;
  axisLineWidth: number;
  tickLength: number;
  tickDirection: "out" | "in";
  /** Gap between tick labels and ticks, in points. */
  tickLabelGap: number;
  /** Gap between tick labels and the axis title, in points. */
  axisTitleGap: number;
  errorBarWidth: number;
  /** Error bar cap width as a fraction of the bar or mean-line width. */
  capFraction: number;
  bracketLineWidth: number;
  bracketTick: number;
  margin: number;
  /** Panel letter (a, b, c or A, B, C) size in points and case. */
  panelLabelSize: number;
  panelLabelUpper: boolean;
  /** Smallest and largest text the journal allows, in points (panel letters aside). */
  textRange: [number, number];
  /** Thinnest line allowed, in points. */
  minLine: number;
}

/**
 * Nature style, the default. Follows Nature's final-artwork rules: sans-serif
 * (Helvetica or Arial), text no larger than 7 pt and no smaller than 5 pt, and
 * lines 0.25 to 1 pt at final printed size. Science asks for about 7 pt
 * lettering, never below 5 pt. Graphs are drawn at the size they will print.
 */
export const JOURNAL: GraphStyle = {
  fontFamily: "Arial, Arimo, 'Liberation Sans', Helvetica, sans-serif",
  fontWeight: 400,
  titleSize: 7,
  tickLabelScale: 6 / 7,
  axisLineWidth: 0.5,
  tickLength: 2.5,
  tickDirection: "out",
  tickLabelGap: 1.5,
  axisTitleGap: 3,
  errorBarWidth: 0.5,
  capFraction: 0.5,
  bracketLineWidth: 0.5,
  bracketTick: 2,
  margin: 3,
  panelLabelSize: 8,
  panelLabelUpper: false,
  textRange: [5, 7],
  minLine: 0.25,
};

/** Science: about 7 pt Helvetica lettering, lines at least 0.5 pt, panel letters A, B, C in 10 pt bold. */
export const SCIENCE: GraphStyle = {
  ...JOURNAL,
  fontFamily: "Helvetica, Arial, Arimo, 'Liberation Sans', sans-serif",
  panelLabelSize: 10,
  panelLabelUpper: true,
  minLine: 0.5,
};

/** Cell Press: Arial only, 6 to 8 pt at print size, capital panel letters. */
export const CELL: GraphStyle = {
  ...JOURNAL,
  fontFamily: "Arial, Arimo, 'Liberation Sans', Helvetica, sans-serif",
  panelLabelSize: 9,
  panelLabelUpper: true,
  textRange: [6, 8],
};

export const CLASSIC: GraphStyle = {
  fontFamily: "Arial, Arimo, 'Liberation Sans', Helvetica, sans-serif",
  fontWeight: 700,
  titleSize: 14,
  tickLabelScale: 0.95,
  axisLineWidth: 1,
  tickLength: 5.6,
  tickDirection: "out",
  tickLabelGap: 2.8,
  axisTitleGap: 8.4,
  errorBarWidth: 1,
  capFraction: 0.5,
  bracketLineWidth: 1,
  bracketTick: 4,
  margin: 7,
  panelLabelSize: 18,
  panelLabelUpper: true,
  textRange: [0, Infinity],
  minLine: 0,
};

export interface Palette {
  name: string;
  /** Fixed colors, used in order for successive groups or data sets. */
  fills?: string[];
  /** A continuous color map, given as evenly spaced stops; groups are spread evenly across it. */
  stops?: string[];
  /** Outline color for bars and boxes. */
  stroke: string;
}

export const DEFAULT_PALETTE = "Viridis";

export const PALETTES: Palette[] = [
  { name: "Viridis", stops: ["#440154", "#482878", "#3e4989", "#31688e", "#26828e", "#1f9e89", "#35b779", "#6ece58", "#b5de2b", "#fde725"], stroke: "#000000" },
  { name: "Viridis, reversed", stops: ["#fde725", "#b5de2b", "#6ece58", "#35b779", "#1f9e89", "#26828e", "#31688e", "#3e4989", "#482878", "#440154"], stroke: "#000000" },
  { name: "Yellow-green-blue", stops: ["#ffffd9", "#edf8b1", "#c7e9b4", "#7fcdbb", "#41b6c4", "#1d91c0", "#225ea8", "#253494", "#081d58"], stroke: "#000000" },
  { name: "Plasma", stops: ["#0d0887", "#46039f", "#7201a8", "#9c179e", "#bd3786", "#d8576b", "#ed7953", "#fb9f3a", "#fdca26", "#f0f921"], stroke: "#000000" },
  { name: "Cividis", stops: ["#00204d", "#00336f", "#39486b", "#575d6d", "#707173", "#8a8779", "#a69d75", "#c4b56c", "#e4cf5b", "#ffea46"], stroke: "#000000" },
  // Okabe–Ito colors, readable by people with color vision deficiency.
  { name: "Colorblind safe", fills: ["#0072B2", "#E69F00", "#009E73", "#CC79A7", "#56B4E9", "#D55E00", "#F0E442", "#000000"], stroke: "#000000" },
  { name: "Black and white", fills: ["#ffffff", "#bdbdbd", "#636363", "#000000"], stroke: "#000000" },
  { name: "Grays", fills: ["#f0f0f0", "#bdbdbd", "#969696", "#525252", "#252525"], stroke: "#000000" },
  { name: "Pastel", fills: ["#a6cee3", "#b2df8a", "#fb9a99", "#fdbf6f", "#cab2d6", "#ffff99"], stroke: "#000000" },
];

export function palette(name: string): Palette {
  return PALETTES.find((p) => p.name === name) ?? PALETTES[0];
}

function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return "#" + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

/** Color of a continuous map at position t between 0 and 1. */
export function mapColor(stops: string[], t: number): string {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i], stops[i + 1], x - i);
}

/** Color for series `index` of `count`, honoring a per-series override. */
export function seriesColor(paletteName: string, index: number, count: number, override?: string): string {
  if (override) return override;
  const p = palette(paletteName);
  if (p.stops) return mapColor(p.stops, count <= 1 ? 0.35 : index / (count - 1));
  const fills = p.fills ?? ["#000000"];
  return fills[index % fills.length];
}

/** A small set of swatches that shows what a palette looks like. */
export function paletteSwatches(name: string, count = 5): string[] {
  return Array.from({ length: count }, (_, i) => seriesColor(name, i, count));
}

/** Approximate advance widths for bold Arial, as a fraction of the font size. */
const WIDTHS: Record<string, number> = {
  " ": 0.278, "-": 0.333, ".": 0.278, ",": 0.278, "0": 0.556, "1": 0.556, "2": 0.556, "3": 0.556, "4": 0.556,
  "5": 0.556, "6": 0.556, "7": 0.556, "8": 0.556, "9": 0.556, "*": 0.389, "(": 0.333, ")": 0.333, "%": 0.889,
  i: 0.278, l: 0.278, j: 0.278, t: 0.333, f: 0.333, r: 0.389, I: 0.278, m: 0.889, w: 0.778, M: 0.833, W: 0.944,
};

/** Estimated rendered width of text, used for layout before the browser measures it. */
export function textWidth(text: string, size: number): number {
  let w = 0;
  for (const ch of text) {
    w += WIDTHS[ch] ?? (ch >= "A" && ch <= "Z" ? 0.722 : 0.611);
  }
  return w * size;
}

export type StyleName = "Nature" | "Science" | "Cell" | "Classic";

export interface StylePreset {
  style: GraphStyle;
  label: string;
  /** One line shown under the preset, saying where its numbers come from. */
  note: string;
  fontSize: number;
  lineWidth: number;
  symbolSize: number;
  /** Default plot-area size in points for column and XY graphs. */
  column: [number, number];
  xy: [number, number];
}

export const STYLES: Record<StyleName, StylePreset> = {
  Nature: {
    style: JOURNAL,
    label: "Nature",
    note: "Arial 7 pt, 0.5 pt lines, panel letters a, b, c. Single column 89 mm.",
    fontSize: 7,
    lineWidth: 0.5,
    symbolSize: 3,
    column: [Math.round(32 * MM), Math.round(30 * MM)],
    xy: [Math.round(36 * MM), Math.round(30 * MM)],
  },
  Science: {
    style: SCIENCE,
    label: "Science",
    note: "Helvetica 7 pt, 0.5 pt lines, panel letters A, B, C. Single column 57 mm.",
    fontSize: 7,
    lineWidth: 0.5,
    symbolSize: 3,
    column: [Math.round(28 * MM), Math.round(28 * MM)],
    xy: [Math.round(32 * MM), Math.round(28 * MM)],
  },
  Cell: {
    style: CELL,
    label: "Cell",
    note: "Arial 7 pt, 0.5 pt lines, panel letters A, B, C. Single column 85 mm.",
    fontSize: 7,
    lineWidth: 0.5,
    symbolSize: 3.2,
    column: [Math.round(30 * MM), Math.round(32 * MM)],
    xy: [Math.round(36 * MM), Math.round(32 * MM)],
  },
  Classic: {
    style: CLASSIC,
    label: "Classic",
    note: "Large bold text and 1 pt lines, for slides and posters.",
    fontSize: 14,
    lineWidth: 1,
    symbolSize: 6,
    column: [150, 170],
    xy: [200, 170],
  },
};

export const DEFAULT_STYLE: StyleName = "Nature";

/** Maps saved names, including the older "Journal", to a preset name. */
export function presetName(name: string | undefined): StyleName {
  if (name && name in STYLES) return name as StyleName;
  return DEFAULT_STYLE;
}

export function styleFor(name: string | undefined): GraphStyle {
  return STYLES[presetName(name)].style;
}
