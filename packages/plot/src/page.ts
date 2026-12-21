// Layout pages: several graphs, text boxes and arrows arranged into one figure.
import type { LayoutItem, LayoutPage } from "./model";
import { annotationBounds, annotationSvg, type Rect } from "./render";
import { styleFor } from "./style";
import { mmToPt } from "./units";

/** A rendered graph ready to place: its SVG markup and natural size in points. */
export interface PlacedSource {
  svg: string;
  width: number;
  height: number;
}

export interface PageRender {
  svg: string;
  /** Box of every item on the page, in page points. */
  bounds: { id: string; bounds: Rect }[];
}

/** Box of one layout item, given the graphs' natural sizes. */
export function itemBounds(item: LayoutItem, sources: Map<string, PlacedSource>): Rect {
  if (item.kind === "graph") {
    const src = sources.get(item.graphId);
    return { x: item.x, y: item.y, w: (src?.width ?? 100) * item.scale, h: (src?.height ?? 80) * item.scale };
  }
  return annotationBounds(item);
}

/** Inner markup of a graph SVG (everything between the outer svg tags). */
const inner = (svg: string) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");

/** Gives each placed graph's clip-path ids a unique prefix so two graphs on one page do not clash. */
const uniqueIds = (markup: string, prefix: string) => markup.replace(/id="([^"]+)"/g, `id="${prefix}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#${prefix}-$1)`);

/**
 * Draws the page, or only the chosen items cropped to their joint box when `only` is given
 * (used to copy a rectangle selection as vectors).
 */
export function renderPage(page: LayoutPage, sources: Map<string, PlacedSource>, only?: string[]): PageRender {
  const font = styleFor("Nature").fontFamily;
  const items = only ? page.items.filter((i) => only.includes(i.id)) : page.items;
  const bounds = items.map((i) => ({ id: i.id, bounds: itemBounds(i, sources) }));
  let ox = 0;
  let oy = 0;
  let w = page.width;
  let h = page.height;
  if (only) {
    const x0 = Math.min(...bounds.map((b) => b.bounds.x));
    const y0 = Math.min(...bounds.map((b) => b.bounds.y));
    const x1 = Math.max(...bounds.map((b) => b.bounds.x + b.bounds.w));
    const y1 = Math.max(...bounds.map((b) => b.bounds.y + b.bounds.h));
    [ox, oy, w, h] = bounds.length ? [x0, y0, x1 - x0, y1 - y0] : [0, 0, 1, 1];
  }
  const parts: string[] = [];
  items.forEach((item, n) => {
    if (item.kind === "graph") {
      const src = sources.get(item.graphId);
      if (!src) return;
      parts.push(`<g transform="translate(${r(item.x - ox)} ${r(item.y - oy)}) scale(${r(item.scale)})" data-role="layout-graph" data-item="${String(item.id).replace(/[^\w-]/g, "")}">${uniqueIds(inner(src.svg), `g${n}`)}</g>`);
    } else {
      parts.push(only ? `<g transform="translate(${r(-ox)} ${r(-oy)})">${annotationSvg(item, font)}</g>` : annotationSvg(item, font));
    }
  });
  // Not rounded to whole points: a page of 89 mm must export at 89 mm.
  const W = Math.round(w * 1000) / 1000;
  const H = Math.round(h * 1000) / 1000;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}pt" height="${H}pt" viewBox="0 0 ${W} ${H}">` +
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>` +
    parts.join("") +
    `</svg>`;
  return { svg, bounds };
}

const r = (n: number) => String(Math.round(n * 100) / 100);

/** Common page sizes, in points. Journal widths are exact, so a page exports at the width the journal prints. */
export const PAGE_SIZES: { name: string; width: number; height: number }[] = [
  { name: "Nature single column (89 mm)", width: mmToPt(89), height: mmToPt(70) },
  { name: "Nature double column (183 mm)", width: mmToPt(183), height: mmToPt(120) },
  { name: "Science 3 columns (18.4 cm)", width: mmToPt(184), height: mmToPt(120) },
  { name: "Cell full width (17.4 cm)", width: mmToPt(174), height: mmToPt(120) },
  { name: "US Letter", width: 612, height: 792 },
  { name: "A4", width: mmToPt(210), height: mmToPt(297) },
  { name: "Slide 16:9", width: 720, height: 405 },
];

/** Pages saved by older versions had presets rounded to whole points; this gives them the exact size. */
export function exactPageSize(page: { width: number; height: number }): { width: number; height: number } {
  const p = PAGE_SIZES.find((s) => Math.abs(s.width - page.width) < 1);
  if (!p) return { width: page.width, height: page.height };
  return { width: p.width, height: Math.abs(p.height - page.height) < 2 ? p.height : page.height };
}
