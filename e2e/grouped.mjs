// End-to-end check of grouped data: a new grouped table, pasting a whole table, the legend,
// converting a column table, and a two-group test shown as a bracket.
// Usage: npm run build && node e2e/grouped.mjs <chrome-path> <out-dir>
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const chromePath = process.argv[2] ?? "/usr/bin/google-chrome";
const out = process.argv[3] ?? "/tmp/graphling-shots";
mkdirSync(out, { recursive: true });
const server = spawn("npx", ["vite", "preview", "--port", "4177", "--strictPort"], { cwd: "apps/app", stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: chromePath, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
page.setDefaultTimeout(8000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const check = (cond, msg) => {
  if (!cond) throw new Error("FAILED: " + msg);
  console.log("ok  " + msg);
};
const count = (role) => page.locator(`.graph-svg [data-role="${role}"]`).count();
const paste = (selector, text) =>
  page.locator(selector).evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    el.focus();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
const menu = async (name, item) => {
  await page.click(`.menubar .menu > button:text-is('${name}')`);
  await page.click(`.menu-list button:has-text('${item}')`);
};
try {
  await page.goto("http://localhost:4177/");
  await page.waitForSelector(".start");
  await page.click(".welcome-type:has-text('Grouped')");
  await page.screenshot({ path: `${out}/g1-start.png` });
  await page.click("button.primary:has-text('Create')");
  await page.waitForSelector(".graph-paper");
  check((await count("point")) === 12 && (await count("legend-item")) === 2, "a new grouped graph shows every value and a legend naming both groups");

  // Paste a whole table, titles included, over the starter values.
  await page.click(".nav-name >> nth=0");
  await page.waitForSelector(".grid");
  await paste('.grid input[data-cell="0:0"]', "\tWT\t\t\tHet\t\t\tKO\t\t\nVehicle\t1\t1.2\t0.9\t1.1\t1\t0.95\t0.9\t1\t1.05\nDrug A\t3.1\t2.8\t3.3\t2.2\t2\t2.4\t1.1\t1.3\t1.2\nDrug B\t4.5\t4.9\t4.2\t3\t3.3\t2.8\t1.6\t1.4\t1.5\n");
  await page.waitForTimeout(200);
  check((await page.locator(".grid input[aria-label='Group title']").evaluateAll((els) => els.map((e) => e.value).join())) === "WT,Het,KO", "pasting a table with its titles fills groups, categories and replicates");
  await page.fill("input[aria-label='Category 3']", "Drug C");
  await page.screenshot({ path: `${out}/g2-table.png` });
  await page.click(".tabs button:text-is('Graph'), button:text-is('Graph')");
  await page.waitForSelector(".graph-paper");
  check((await count("point")) === 27 && (await count("legend-item")) === 3, "the graph follows: 27 points and three legend entries");
  check((await page.locator(".graph-svg svg").innerHTML()).includes(">Drug C<"), "a renamed category is relabelled on the X axis");
  await page.screenshot({ path: `${out}/g3-graph.png` });

  // Move the legend, then recolour from its card.
  const box = async () => page.locator(".legend-grab").boundingBox();
  const b0 = await box();
  await page.mouse.move(b0.x + 10, b0.y + 10);
  await page.mouse.down();
  await page.mouse.move(b0.x - 300, b0.y + 5, { steps: 6 });
  await page.mouse.up();
  const b1 = await box();
  check(b1.x < b0.x - 150, "the legend can be dragged onto the plot");
  await page.screenshot({ path: `${out}/g4-dragged.png` });
  await page.locator(".legend-grab").dblclick();
  await page.fill("input[aria-label='Colour of KO']", "#cc3311");
  check((await page.locator('.graph-svg circle[fill="#cc3311"]').count()) === 10, "one colour change recolours the group in every category and in the legend");
  await page.screenshot({ path: `${out}/g5-card.png` });
  await page.click(".popover button:text-is('Above')");
  await page.keyboard.press("Escape");
  const top = await box();
  const paper = await page.locator(".graph-paper").boundingBox();
  check(top.y - paper.y < 40, "the legend can sit above the plot");
  await page.screenshot({ path: `${out}/g6-top.png` });

  // Bars, then a t test between two groups in one category.
  await page.click(".type-strip button[aria-label='Grouped bar graph']");
  check((await count("bar")) === 9 && (await count("point")) === 27, "grouped bars keep every value as a point");
  await menu("Insert", "Analysis of this table");
  await page.waitForSelector(".modal[aria-label='Analyze']");
  const selects = page.locator(".modal .opts select");
  await selects.nth(0).selectOption({ label: "Drug A: WT" });
  await selects.nth(1).selectOption({ label: "Drug A: KO" });
  await page.click(".modal button.primary");
  await page.waitForTimeout(300);
  await page.click("button:text-is('Graph')");
  await page.waitForSelector('.graph-svg [data-role="bracket"]');
  check((await count("bracket")) === 1, "a t test between two groups is drawn as a bracket");
  await page.screenshot({ path: `${out}/g7-bars.png` });

  // A column table whose titles hold both variables becomes a grouped graph.
  await menu("Insert", "Data table");
  await page.click(".welcome-type:has-text('Column')");
  await page.check("input[name='start-data'] >> nth=0");
  await page.click("button.primary:has-text('Create')");
  await page.waitForSelector(".grid");
  await paste('.grid input[data-cell="0:0"]', "WT vehicle\tWT drug\tKO vehicle\tKO drug\n1\t3\t1.1\t1.4\n1.2\t3.4\t0.9\t1.2\n0.9\t2.9\t1\t1.5\n");
  await menu("Insert", "Graph of this table");
  await page.click(".gallery-card:has-text('Grouped dot plot')");
  await page.waitForSelector(".convert-modal");
  await page.screenshot({ path: `${out}/g8-convert.png` });
  await page.click(".convert-options label:has-text('last part')");
  await page.click("button:has-text('Convert and draw graph')");
  await page.waitForSelector(".graph-paper");
  const svg = await page.locator(".graph-svg svg").innerHTML();
  check((await count("point")) === 12 && [">WT<", ">KO<", ">vehicle<", ">drug<"].every((s) => svg.includes(s)), "titles such as “WT vehicle” split into the X axis and the legend");
  await page.screenshot({ path: `${out}/g9-converted.png` });

  // A legend on an ordinary dot plot.
  await page.click(".type-strip button[aria-label='Dot plot']");
  await page.click("button:has-text('Convert and draw graph')");
  await page.waitForTimeout(300);
  check((await count("legend")) === 0, "ordinary dot plots start without a legend");
  await page.click("label:has-text('Show legend')");
  check((await count("legend-item")) === 4, "and can show one");

  check(errors.length === 0, `no errors in the page console${errors.length ? ": " + errors.join(" | ") : ""}`);
} catch (e) {
  await page.screenshot({ path: `${out}/g-failure.png` });
  throw e;
} finally {
  await browser.close();
  server.kill();
}
