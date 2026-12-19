import { saveFile } from "./fileio";

const safe = (s: string) => s.replace(/[^\w\- ]+/g, "").trim() || "graph";

export async function exportSvg(svg: string, name: string) {
  return saveFile(`${safe(name)}.svg`, svg, "svg", "SVG image");
}

/** Rasterizes the SVG at the given resolution (dots per inch). */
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
  return new Uint8Array(await blob.arrayBuffer());
}

export async function exportPng(svg: string, name: string, dpi = 300) {
  return saveFile(`${safe(name)}.png`, await svgToPng(svg, dpi), "png", "PNG image");
}

export async function exportPdf(svg: string, name: string) {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import("jspdf"), import("svg2pdf.js")]);
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const w = m ? parseFloat(m[1]) : 400;
  const h = m ? parseFloat(m[2]) : 300;
  const el = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  const doc = new jsPDF({ orientation: w > h ? "landscape" : "portrait", unit: "pt", format: [w, h] });
  await svg2pdf(el as unknown as Element, doc, { x: 0, y: 0, width: w, height: h });
  return saveFile(`${safe(name)}.pdf`, new Uint8Array(doc.output("arraybuffer")), "pdf", "PDF document");
}
