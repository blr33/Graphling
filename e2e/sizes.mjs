// End-to-end check that sizes are what the app says: resizing on a layout never changes text,
// and exported PDF, SVG and PNG files have the size in millimetres shown under the drawing.
// Usage: npm run build && node e2e/sizes.mjs <chrome-path> <out-dir>
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const chromePath = process.argv[2] ?? "/usr/bin/google-chrome";
const out = process.argv[3] ?? "/tmp/graphling-shots";
mkdirSync(out, { recursive: true });
const server = spawn("npx", ["vite", "preview", "--port", "4176", "--strictPort"], { cwd: "apps/app", stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: chromePath, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const menu = async (name, item) => {
  await page.click(`.menubar .menu > button:text-is('${name}')`);
  await page.click(`.menu-list button:has-text('${item}')`);
};
const check = (cond, msg) => {
  if (!cond) throw new Error("FAILED: " + msg);
  console.log("ok  " + msg);
};
const save = async (item, file) => {
  const [d] = await Promise.all([page.waitForEvent("download"), menu("File", item)]);
  await d.saveAs(`${out}/${file}`);
  return readFileSync(`${out}/${file}`);
};
const PT = 72 / 25.4;
const near = (a, b, tol = 0.1) => Math.abs(a - b) <= tol;
/** Width and height in mm of each exported format. */
const fileSizes = async (name) => {
  const svg = (await save("SVG", `${name}.svg`)).toString();
  const s = /width="([\d.]+)pt" height="([\d.]+)pt"/.exec(svg);
  const pdf = (await save("PDF", `${name}.pdf`)).toString("latin1");
  const b = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(pdf);
  const res = { svg: [s[1] / PT, s[2] / PT], pdf: [b[1] / PT, b[2] / PT] };
  for (const dpi of [300, 600]) {
    const png = await save(`PNG (${dpi} dpi)`, `${name}-${dpi}.png`);
    const at = png.indexOf("pHYs");
    if (at < 0) throw new Error("FAILED: the PNG has no resolution");
    res[`png${dpi}`] = [0, 4].map((o) => (png.readUInt32BE(16 + o) / png.readUInt32BE(at + 4 + o)) * 1000);
  }
  return res;
};
const field = async (label, value) => {
  await page.fill(label, String(value));
  await page.press(label, "Enter");
};
const texts = () => page.locator(".page-paper svg text").evaluateAll((els) => [...new Set(els.map((e) => (parseFloat(e.getAttribute("font-size")) * Math.hypot(e.getCTM().a, e.getCTM().b)) / Math.hypot(e.ownerSVGElement.getCTM()?.a ?? 1, 0)))].map((x) => x.toFixed(2)).sort().join(","));
try {
  await page.goto("http://localhost:4176/");
  await page.click("button.primary:has-text('Create')");
  await page.waitForSelector(".graph-paper");

  await field("label.field:has-text('Whole width') input", 60);
  await field("label.field:has-text('Whole height') input", 45);
  check((await page.locator(".size-line").innerText()).includes("60 × 45 mm"), "a graph can be set to an exact printed size");
  check((await page.locator(".size-line").innerText()).includes("within Nature's limits"), "the graph is checked against the journal's limits");
  for (const [k, v] of Object.entries(await fileSizes("size-graph"))) check(near(v[0], 60) && near(v[1], 45), `graph ${k} measures ${v.map((x) => x.toFixed(2)).join(" × ")} mm`);
  const zoomTo = async (item) => {
    await page.click("button[aria-label='Zoom']");
    await page.click(`[role^="menuitem"]:has-text('${item}')`);
  };
  await zoomTo("300%");
  check((await page.locator(".size-line").innerText()).includes("60 × 45 mm"), "zooming does not change the printed size");
  await zoomTo("actual size");
  const paper = await page.locator(".graph-paper").boundingBox();
  check(near(paper.width, (60 / 25.4) * 96, 0.5), "at 100% the graph is 60 mm wide on a 96 dpi screen");
  await page.screenshot({ path: `${out}/s1-graph.png` });

  // Greek letters and symbols must survive the PDF, whose built-in fonts lack them.
  await page.fill("section:has(h4:text-is('X axis')) input >> nth=0", "α-Syn (µM), Δ ≥ 5 × 10⁻³");
  const greek = (await save("PDF", "size-greek.pdf")).toString("latin1");
  check(/LiberationSans/.test(greek) && /DejaVuSans/.test(greek) && /FontFile2/.test(greek), "text with Greek letters and symbols embeds a font that has them");
  await page.fill("section:has(h4:text-is('X axis')) input >> nth=0", "");

  await menu("Insert", "Layout page");
  await page.waitForSelector(".page-paper");
  const before = await texts();
  await page.locator(".item-hit").first().click();
  const c = await page.locator(".item-corner").boundingBox();
  await page.mouse.move(c.x + 6, c.y + 6);
  await page.mouse.down();
  await page.mouse.move(c.x + 186, c.y + 96, { steps: 8 });
  await page.mouse.up();
  const w = Number(await page.inputValue("input[aria-label='Graph width (mm)']"));
  check(w > 75, `dragging a graph's corner on a layout resizes it (now ${w} mm wide)`);
  check((await texts()) === before, `its text keeps its size (${before} pt)`);
  await field("input[aria-label='Graph width (mm)']", 89);
  check((await page.inputValue("input[aria-label='Graph width (mm)']")) === "89", "a graph can be typed to 89 mm on the layout");
  check((await texts()) === before, "and its text still keeps its size");
  await page.screenshot({ path: `${out}/s2-layout.png` });
  await page.keyboard.press("Escape");
  for (const [k, v] of Object.entries(await fileSizes("size-layout"))) check(near(v[0], 183) && near(v[1], 120), `layout ${k} measures ${v.map((x) => x.toFixed(2)).join(" × ")} mm`);

  await page.click("button[aria-label='Page size']");
  await field("input[aria-label='Page width (mm)']", 80);
  await page.keyboard.press("Escape");
  const warn = await page.locator(".size-line").innerText();
  check(/past the page edge/.test(warn) && /figure widths are 89/.test(warn), "a graph cut off by the page, and a width the journal does not print, are reported");
  await page.screenshot({ path: `${out}/s3-warnings.png` });

  // A project from an older version, where a layout scaled a graph and its text to half size.
  const [saved] = await Promise.all([page.waitForEvent("download"), menu("File", "Save…")]);
  await saved.saveAs(`${out}/sizes.graphling`);
  const project = JSON.parse(readFileSync(`${out}/sizes.graphling`, "utf8"));
  project.layouts[0].width = 519;
  project.layouts[0].items[0].scale = 0.5;
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), menu("File", "Open…")]);
  await chooser.setFiles({ name: "old.graphling", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await page.waitForTimeout(500);
  await page.click(".tabs button:has-text('Layout')");
  await page.waitForSelector(".page-paper");
  check((await texts()) === "3.00,3.50" && /Smallest text is 3 pt/.test(await page.locator(".size-line").innerText()), "text shrunk by an older version is reported");
  const old = await page.locator(".item-hit").first().boundingBox();
  await page.click(".size-line button:has-text('Restore text size')");
  const now = await page.locator(".item-hit").first().boundingBox();
  check((await texts()) === before && near(now.width, old.width, 0.5) && near(now.height, old.height, 0.5), "Restore text size brings the text back and keeps the graph's size");
  check(/183 × 120 mm/.test(await page.locator(".size-line").innerText()), "its rounded page width is corrected to 183 mm");

  check(errors.length === 0, `no errors on the page${errors.length ? ": " + errors.join(" | ") : ""}`);
} finally {
  await browser.close();
  server.kill();
}
