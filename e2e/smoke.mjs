// End-to-end smoke test: drives the built app in Chrome and saves screenshots.
// Usage: npm run build && node e2e/smoke.mjs <chrome-path> <out-dir>
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

const chromePath = process.argv[2] ?? "/usr/bin/google-chrome";
const out = process.argv[3] ?? "/tmp/graphling-shots";
const server = spawn("npx", ["vite", "preview", "--port", "4173", "--strictPort"], { cwd: "apps/app", stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: chromePath, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const check = (cond, msg) => {
  if (!cond) throw new Error("FAILED: " + msg);
  console.log("ok  " + msg);
};
try {
  await page.goto("http://localhost:4173/");
  await page.waitForSelector(".start");
  await page.screenshot({ path: `${out}/1-start.png` });
  check((await page.locator(".type-card").count()) === 5, "start screen lists five table types");
  // Step 3 offers the journal styles; Create starts with a few starter values only.
  check((await page.locator(".style-card").count()) === 4, "start screen offers Nature, Science, Cell and Classic styles");
  await page.click("button.primary:has-text('Create')");
  await page.waitForSelector(".graph-paper");
  check((await page.locator('.graph-svg [data-role="point"]').count()) === 6, "a new table starts with six starter values, not full example data");
  check((await page.locator('.graph-svg [data-role="bracket"]').count()) === 0, "a new table has no analysis until asked");

  // Full example data lives in its own gallery, in each journal style.
  await page.click("button:has-text('Examples')");
  await page.waitForSelector(".example-card");
  check((await page.locator(".example-card").count()) === 6, "Examples gallery lists six example datasets");
  await page.click(".examples-head button:has-text('Science')");
  await page.screenshot({ path: `${out}/2a-examples-science.png` });
  await page.click(".examples-head button:has-text('Nature')");
  await page.screenshot({ path: `${out}/2b-examples-nature.png` });
  await page.click(".example-card:has-text('Target engagement')");
  await page.waitForSelector('.graph-svg [data-role="bracket"]');
  await page.screenshot({ path: `${out}/2-graph.png` }); await page.mouse.move(5, 890); await page.screenshot({ path: `${out}/2-graph-clean.png` });
  const nBr = await page.locator('.graph-svg [data-role="bracket"]').count();
  check(nBr >= 2, `engagement example shows ${nBr} Dunnett brackets`);
  check((await page.locator('.graph-svg [data-role="separator"]').count()) === 1, "control separator is drawn");

  // Drag one bar-width handle: every group's mean line must change together.
  const widths = async () => page.$$eval('.graph-svg [data-role="meanline"]', (els) => els.map((e) => Number(e.getAttribute("x2")) - Number(e.getAttribute("x1"))));
  const before = await widths();
  await page.hover(".graph-paper");
  const h = page.locator(".bar-handle").first();
  const box = await h.boundingBox();
  await page.mouse.move(box.x + 5, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 45, box.y + 10, { steps: 8 });
  await page.mouse.up();
  const after = await widths();
  check(after.every((w, i) => w > before[i] * 1.2) && new Set(after.map((w) => w.toFixed(2))).size === 1, `dragging one handle widened all ${after.length} mean lines equally (${before[0].toFixed(1)} → ${after[0].toFixed(1)})`);

  // Select all groups and recolor them at once.
  await page.click('.graph-svg [data-series] >> nth=0');
  await page.keyboard.press("Control+a");
  check((await page.locator(".sel-box").count()) === 5, "Ctrl+A selects all five groups");
  await page.locator('.format input[type="color"]').fill("#cc3311");
  const fills = await page.$$eval('.graph-svg [data-role="point"]', (els) => [...new Set(els.map((e) => e.getAttribute("fill")))]);
  check(fills.length === 1 && fills[0] === "#cc3311", "one color change recolored every group");
  await page.screenshot({ path: `${out}/3-recolored.png` });

  // Apply a palette to the whole graph, switch to bars.
  await page.click(".palette:has-text('Viridis, reversed')");
  await page.click(".seg button:has-text('Bar')");
  await page.screenshot({ path: `${out}/4-bars.png` });
  check((await page.locator('.graph-svg [data-role="bar"]').count()) === 5, "switching to a bar graph draws five bars");

  // Drag the Y axis to rescale.
  const ymax0 = Number(await page.locator(".format .pair .field input").nth(1).inputValue());
  const ax = await page.locator(".axis-grab.y").boundingBox();
  await page.mouse.move(ax.x + ax.width / 2, ax.y + ax.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(ax.x + ax.width / 2, ax.y + ax.height * 0.6, { steps: 6 });
  await page.mouse.up();
  const ymax = await page.locator(".format .pair .field input").nth(1).inputValue();
  check(Number(ymax) > ymax0, `dragging the Y axis down raised its maximum to ${ymax}`);

  // Export a vector PDF and check it holds drawing commands and text, not a picture.
  const [download] = await Promise.all([page.waitForEvent("download"), page.click(".export-group button:has-text('PDF')")]);
  const { readFileSync } = await import("node:fs");
  const pdfPath = `${out}/graph.pdf`;
  await download.saveAs(pdfPath);
  const pdf = readFileSync(pdfPath).toString("latin1");
  check(pdf.startsWith("%PDF") && !/\/Subtype\s*\/Image/.test(pdf) && /\/Font/.test(pdf), "PDF export is vector (fonts and paths, no embedded picture)");

  // Copy the graph: in a browser the clipboard gets SVG text and a PNG.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://localhost:4173" });
  await page.click("button:has-text('Copy graph')");
  await page.waitForSelector(".toast:has-text('Copied')");
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check(clip.startsWith("<svg") && clip.includes("Vehicle"), "Copy graph puts the SVG on the clipboard");

  // Results and the data table.
  await page.click(".navigator li:has(input[value^='Engagement:'])");
  await page.waitForSelector(".results");
  await page.screenshot({ path: `${out}/5-results.png` });
  check((await page.locator(".summary").innerText()).includes("differ"), "results show a plain-English summary");
  await page.click(".navigator li:has(input[value='Target engagement']) >> nth=0");
  await page.waitForSelector(".grid");
  await page.locator('input[data-cell="1:0"]').fill("150");
  await page.keyboard.press("Enter");
  await page.screenshot({ path: `${out}/6-table.png` });

  // Command palette.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("analyze");
  check((await page.locator(".palette-box li").count()) >= 1, "command palette finds Analyze");
  await page.keyboard.press("Escape");

  // A new XY table with a dose-response fit.
  await page.click("button:has-text('Examples')");
  await page.click(".examples-head button:has-text('Cell')");
  await page.click(".example-card:has-text('DC50')");
  await page.waitForSelector('.graph-svg [data-role="fit"]');
  await page.screenshot({ path: `${out}/7-xy.png` });
  check((await page.locator('.graph-svg [data-role="fit"]').count()) === 2, "degrader example (Cell style) shows two fitted curves");
  await page.click(".navigator li:has(input[value^='Degradation:'])");
  await page.screenshot({ path: `${out}/8-fit-results.png` });
  check(errors.length === 0, `no errors in the page console${errors.length ? ": " + errors.join(" | ") : ""}`);
} finally {
  await browser.close();
  server.kill();
}
