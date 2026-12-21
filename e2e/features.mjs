// End-to-end check of curve fitting, exclusions, Prism and plate-reader import, layout snapping,
// style copy, colour-vision preview and exact-P brackets.
// Usage: npm run build && node e2e/features.mjs <chrome-path> <out-dir>
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const chromePath = process.argv[2] ?? "/usr/bin/google-chrome";
const out = process.argv[3] ?? "/tmp/graphling-shots";
mkdirSync(out, { recursive: true });
const server = spawn("npx", ["vite", "preview", "--port", "4174", "--strictPort"], { cwd: "apps/app", stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: chromePath, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const menu = async (name, item) => {
  await page.click(`.menubar .menu > button:text-is('${name}')`);
  await page.click(`.menu-list button:has-text('${item}')`);
};
const check = (cond, msg) => {
  if (!cond) throw new Error("FAILED: " + msg);
  console.log("ok  " + msg);
};
const drop = async (name, content) => {
  const path = `${out}/${name}`;
  writeFileSync(path, content);
  await page.setInputFiles(".drop-box input[type=file]", path);
};
try {
  await page.goto("http://localhost:4174/");
  await page.waitForSelector(".start");
  await page.click("button.primary:has-text('Create')");
  await page.waitForSelector(".graph-paper");

  // Curve fitting on the viability example.
  await menu("File", "Open example data");
  await page.click(".example-card:has-text('Viability')");
  await page.waitForSelector(".graph-paper");
  await menu("Insert", "Analysis of this table");
  await page.waitForSelector(".modal[aria-label='Analyze']");
  await page.selectOption(".modal select:near(:text('Model'))", "log_inhibitor_4pl");
  await page.click(".modal summary");
  await page.screenshot({ path: `${out}/f1-analyze-curvefit.png` });
  await page.click(".modal button.primary");
  await page.waitForTimeout(500);
  const results = await page.locator("main").innerText();
  check(/profile likelihood/i.test(results) && /IC50/.test(results), "curve fit reports IC50 with profile-likelihood intervals");
  await page.screenshot({ path: `${out}/f2-curvefit-results.png` });

  // Exclude a value: right-click it in the data table.
  await page.click(".nav-name >> nth=0");
  await page.waitForSelector(".grid");
  const cell = page.locator(".grid td.num input >> nth=1");
  await cell.click({ button: "right" });
  check((await page.locator(".grid td.excluded").count()) === 1, "right-clicking a value excludes it (struck through)");
  check((await page.locator(".exclusion-log").innerText()).includes("Excluded values (1)"), "the exclusion log lists it");
  await page.fill(".exclusion-log input", "pipetting error");
  await page.screenshot({ path: `${out}/f3-exclusion.png` });
  await page.click(".exclusion-log button:has-text('Put back')");
  check((await page.locator(".grid td.excluded").count()) === 0, "Put back restores it");

  // Prism .pzfx file.
  await drop("example.pzfx", `<?xml version="1.0"?><GraphPadPrismFile><Table ID="T0" TableType="OneWay"><Title>From Prism</Title><YColumn Subcolumns="1"><Title>Ctrl</Title><Subcolumn><d>1</d><d>2</d><d>3</d></Subcolumn></YColumn><YColumn Subcolumns="1"><Title>Drug</Title><Subcolumn><d>5</d><d Excluded="1">50</d><d>6</d></Subcolumn></YColumn></Table></GraphPadPrismFile>`);
  await page.waitForTimeout(400);
  check((await page.locator(".nav-name").evaluateAll((els) => els.map((e) => e.value))).includes("From Prism"), "a .pzfx file opens as a data table");
  check((await page.locator(".grid td.excluded").count()) === 1, "Prism's excluded value arrives excluded");
  await page.screenshot({ path: `${out}/f4-pzfx.png` });

  // Plate-reader file.
  await drop("plate.txt", "Software Version\t3.11\n\nRead 1:450\n\t1\t2\t3\t4\nA\t0.1\t0.2\t0.3\t0.4\nB\t0.11\t0.21\t0.31\tOVRFLW\nC\t0.12\t0.22\t0.32\t0.42\n\nRead 2:570\n\t1\t2\t3\t4\nA\t1\t2\t3\t4\nB\t1\t2\t3\t4\nC\t1\t2\t3\t4\n");
  await page.waitForSelector(".source-view");
  const sv = await page.locator(".source-view").innerText();
  check(/BioTek Gen5 file with 2 plate reads/.test(sv) && /B4 in Read 1:450/.test(sv), "a Gen5 plate file is recognised, with its overflow well named");
  check(/Each plate column is a group/.test(sv) && /Plate heat map/.test(sv), "plate graphs are suggested");
  await page.screenshot({ path: `${out}/f5-plate.png` });

  // Layout: rulers, snapping, panel letters, copy style.
  await menu("Insert", "Layout page");
  await page.waitForSelector(".page-paper");
  for (const i of [0, 1]) {
    await page.click("button.tool-btn[aria-label='Add a graph']");
    await page.locator(".tool-popup .tool-row > button").nth(i).click();
  }
  check((await page.locator(".ruler-x .tick").count()) > 20, "the layout page has millimetre rulers");
  const hits = page.locator(".item-hit");
  const b0 = await hits.nth(0).boundingBox();
  const b1 = await hits.nth(1).boundingBox();
  await page.mouse.move(b1.x + 20, b1.y + 20);
  await page.mouse.down();
  await page.mouse.move(b1.x + 20, b1.y + 60, { steps: 4 });
  await page.mouse.move(b1.x + 20, b0.y + 20 + 2, { steps: 6 });
  const guides = await page.locator(".snap-guide").count();
  await page.screenshot({ path: `${out}/f6-snap.png` });
  await page.mouse.up();
  const b1b = await hits.nth(1).boundingBox();
  check(guides > 0 && Math.abs(b1b.y - b0.y) < 1, `dragging snaps the graph level with its neighbour and shows ${guides} guide line(s)`);
  await page.click("button.tool-btn[aria-label='Arrange']");
  await page.click(".tool-popup button:has-text('Letter the panels')");
  await page.waitForTimeout(300);
  check((await page.locator('.page-paper [data-role="panel-label"]').count()) >= 2, "Letter panels adds a, b to the graphs");
  await page.screenshot({ path: `${out}/f7-layout-letters.png` });

  // Colour-vision preview.
  await menu("View", "Deuteranopia");
  check(await page.locator(".vision-banner").isVisible(), "colour-vision preview shows a banner");
  await page.screenshot({ path: `${out}/f8-deuteranopia.png` });
  await page.click(".vision-banner button");

  // Exact P brackets on the engagement example.
  await menu("File", "Open example data");
  await page.click(".example-card:has-text('Target engagement')");
  await page.waitForSelector('.graph-svg [data-role="bracket"]');
  await page.selectOption("label.field:has-text('Bracket labels') select", "p");
  await page.waitForTimeout(200);
  const brText = await page.locator('.graph-svg [data-role="bracket"]').allTextContents();
  check(brText.some((t) => /P [=<]/.test(t)), "brackets can show exact P values");
  await page.screenshot({ path: `${out}/f9-exact-p.png` });

  check(errors.length === 0, `no errors in the page console${errors.length ? ": " + errors.join(" | ") : ""}`);
} finally {
  await browser.close();
  server.kill();
}
