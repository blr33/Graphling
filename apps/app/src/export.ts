import { setPngDpi } from "@graphling/plot";
import { saveFile } from "./fileio";

const safe = (s: string) => s.replace(/[^\w\- ]+/g, "").trim() || "graph";

export async function exportSvg(svg: string, name: string) {
  return saveFile(`${safe(name)}.svg`, svg, "svg", "SVG image");
}

/** Rasterizes the SVG at the given resolution (dots per inch), and records it so the picture opens at its printed size. */
export async function svgToPng(svg: string, dpi: number): Promise<Uint8Array> {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const w = m ? parseFloat(m[1]) : 400;
  const h = m ? parseFloat(m[2]) : 300;
  const scale = dpi / 72;
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error("Could not draw the graph."));
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(url);
  const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), "image/png"));
  return setPngDpi(new Uint8Array(await blob.arrayBuffer()), dpi);
}

export async function exportPng(svg: string, name: string, dpi = 300) {
  return saveFile(`${safe(name)}.png`, await svgToPng(svg, dpi), "png", "PNG image");
}

/** Converts the graph to a one-page vector PDF the size of the graph. */
export async function svgToPdf(svg: string): Promise<Uint8Array> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import("jspdf"), import("svg2pdf.js")]);
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const w = m ? parseFloat(m[1]) : 400;
  const h = m ? parseFloat(m[2]) : 300;
  const el = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  const doc = new jsPDF({ orientation: w > h ? "landscape" : "portrait", unit: "pt", format: [w, h] });
  await svg2pdf(el as unknown as Element, doc, { x: 0, y: 0, width: w, height: h });
  return new Uint8Array(doc.output("arraybuffer"));
}

export async function exportPdf(svg: string, name: string) {
  return saveFile(`${safe(name)}.pdf`, await svgToPdf(svg), "pdf", "PDF document");
}

/**
 * Copies the graph so it pastes as editable vector artwork in Illustrator and
 * other design and office apps. The desktop app writes PDF, SVG and PNG to the
 * system clipboard; a browser can only offer SVG text and a PNG picture.
 */
export async function copyGraph(svg: string): Promise<"vector" | "browser"> {
  const t = (window as unknown as { __TAURI__?: { core: { invoke: (c: string, a: Record<string, unknown>) => Promise<void> } } }).__TAURI__;
  const png = await svgToPng(svg, 300);
  if (t) {
    const pdf = await svgToPdf(svg);
    await t.core.invoke("copy_graph", { pdf: Array.from(pdf), svg, png: Array.from(png) });
    return "vector";
  }
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/plain": new Blob([svg], { type: "text/plain" }),
      "image/png": new Blob([png as BlobPart], { type: "image/png" }),
    }),
  ]);
  return "browser";
}
