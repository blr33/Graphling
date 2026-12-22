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
const menu = async (name, item) => {
  await page.click(`.menubar .menu > button:text-is('${name}')`);
  await page.click(`.menu-list button:has-text('${item}')`);
};
/** Opens a small icon menu by its name and picks an item, going through a submenu if one is named. */
const pick = async (name, ...path) => {
  await page.click(`button.tool-btn[aria-label='${name}']`);
  for (const [i, item] of path.entries()) await page.click(`.tool-popup ${i ? ".sub " : ""}.tool-row > button:has(.menu-label:text-is('${item}'))`);
};
const check = (cond, msg) => {
  if (!cond) throw new Error("FAILED: " + msg);
  console.log("ok  " + msg);
};
try {
  await page.goto("http://localhost:4173/");
  await page.waitForSelector(".start");
  await page.screenshot({ path: `${out}/1-start.png` });
  check((await page.locator(".welcome-type").count()) === 8, "welcome window lists eight table types down the side");
  check((await page.locator(".welcome-main h2").innerText()).startsWith("Column tables"), "Column is chosen first, with a heading that describes the table");
  check((await page.locator(".format-diagram").count()) === 1, "a picture of the table layout is shown");
  check((await page.locator("select[aria-label='Journal style'] option").count()) === 4, "start screen offers Nature, Science, Cell and Classic styles");
  await page.click(".welcome-type:has-text('Contingency')");
  check(await page.locator("button.primary:has-text('Create')").isDisabled(), "types planned for later can be read about but not created");
  await page.click(".welcome-type:has-text('XY')");
  check((await page.locator(".format-diagram tr.sub").count()) === 1, "XY with replicates shows Y1, Y2, Y3 subcolumns");
  await page.screenshot({ path: `${out}/1b-start-xy.png` });
  await page.click(".welcome-type:has-text('Column')");
  await page.click("button.primary:has-text('Create')");
  await page.waitForSelector(".graph-paper");
  check((await page.locator('.graph-svg [data-role="point"]').count()) === 6, "a new table starts with six starter values, not full example data");
  check((await page.locator('.graph-svg [data-role="bracket"]').count()) === 0, "a new table has no analysis until asked");

  // Full example data lives in its own gallery, in each journal style.
  await menu("File", "Open example data");
  await page.waitForSelector(".example-card");
  check((await page.locator(".example-card").count()) === 8, "Examples gallery lists eight example datasets, including a heat map and grouped data");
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
  await page.locator(".format input[aria-label='Color']").fill("#cc3311");
  const fills = await page.$$eval('.graph-svg [data-role="point"]', (els) => [...new Set(els.map((e) => e.getAttribute("fill")))]);
  check(fills.length === 1 && fills[0] === "#cc3311", "one color change recolored every group");
  await page.screenshot({ path: `${out}/3-recolored.png` });

  // Apply a palette to the whole graph, switch to bars.
  await pick("Colour palette", "Viridis, reversed");
  await page.click(".type-strip button[aria-label='Bar graph']");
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
  const [download] = await Promise.all([page.waitForEvent("download"), menu("File", "PDF (vector)")]);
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
  await menu("File", "Open example data");
  await page.click(".examples-head button:has-text('Cell')");
  await page.click(".example-card:has-text('DC50')");
  await page.waitForSelector('.graph-svg [data-role="fit"]');
  await page.screenshot({ path: `${out}/7-xy.png` });
  check((await page.locator('.graph-svg [data-role="fit"]').count()) === 2, "degrader example (Cell style) shows two fitted curves");
  await page.click(".navigator li:has(input[value^='Degradation:'])");
  await page.screenshot({ path: `${out}/8-fit-results.png` });
  // Tabs and naming.
  check((await page.locator(".tabs button").allInnerTexts()).join(",") === "Data,Graph,Analysis,Layout", "top tabs read Data, Graph, Analysis, Layout");
  await pick("Group the list", "By type");
  check((await page.locator(".navigator h4").allInnerTexts()).some((t) => /^analysis$/i.test(t)), "navigator (by type) says Analysis, not Results");
  await pick("Group the list", "By family");
  check((await page.locator(".navigator li.child").count()) >= 2, "by family, analyses and graphs sit under their data table");
  check((await page.locator(".menubar .menu > button").allInnerTexts()).join(",") === "File,Edit,View,Insert,Format,Analyze,Window,Help", "menu bar reads File, Edit, View, Insert, Format, Analyze, Window, Help");

  // Double-click the Y axis: options card with scale, ticks and reference lines.
  await page.click(".navigator li:has(input[value='Degradation']) >> nth=1");
  await page.waitForSelector('.graph-svg [data-role="fit"]');
  const yTicks = async () => page.locator('.graph-svg [data-role="yaxis"] text').count();
  const t0 = await yTicks();
  await page.locator(".axis-grab.y").dblclick({ position: { x: 6, y: 6 } });
  await page.waitForSelector(".popover");
  check((await page.locator(".popover-head").innerText()).includes("Y axis"), "double-clicking the Y axis opens its options");
  const tickField = page.locator(".popover label:has-text('Major tick interval') input");
  await tickField.fill("10");
  await tickField.press("Enter");
  check((await yTicks()) > t0, `typing a tick interval adds ticks (${t0} → ${await yTicks()})`);
  await page.click(".popover button:has-text('+ Add line')");
  check((await page.locator('.graph-svg [data-role="refline"]').count()) === 1, "Add line draws a reference line");
  await page.selectOption(".popover .ref-line-row select", "dotted");
  check(((await page.locator('.graph-svg [data-role="refline"]').getAttribute("stroke-dasharray")) ?? "").length > 0, "reference line can be dotted");
  await page.mouse.click(1000, 820);
  check((await page.locator(".popover").count()) === 0, "clicking elsewhere closes the options card");
  const refY = async () => Number(await page.locator('.graph-svg [data-role="refline"]').getAttribute("y1"));
  const r0 = await refY();
  const rb = await page.locator(".ref-grab.y").boundingBox();
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await page.mouse.down();
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  check((await refY()) > r0 + 5, "dragging a reference line moves it");

  // Log axes.
  const scaleSel = page.locator("select[aria-label='Y axis scale']");
  await scaleSel.selectOption("log2");
  const tickText = async () => (await page.locator('.graph-svg g[data-role="yaxis"] text').allTextContents()).filter((t) => /^-?[\d.]+$/.test(t)).map(Number);
  const l2 = await tickText();
  check(l2.length >= 2 && l2.every((v) => Number.isInteger(Math.log2(v))), `log 2 axis labels powers of two (${l2.join(", ")})`);
  await page.selectOption("select[aria-label='Y tick labels']", "exponent");
  check((await tickText()).join() === l2.map(Math.log2).join(), "log 2 ticks can be labelled by exponent");
  await page.screenshot({ path: `${out}/log2-axis.png` });
  await page.selectOption("select[aria-label='Y tick labels']", "auto");
  await scaleSel.selectOption("log10");
  check((await page.locator('.graph-svg [data-role="minor-tick"]').count()) > 0, "log 10 axis has minor ticks");
  await page.click(".menubar .menu > button:text-is('Format')");
  await page.click(".menu-list button:has-text('Linear') >> nth=0");
  check((await scaleSel.inputValue()) === "linear", "the Format menu sets the Y axis scale");

  // Text boxes and arrows on the graph.
  await pick("Text", "Text box");
  await pick("Lines", "Arrow");
  check((await page.locator('.graph-svg text[data-role="annotation"]').count()) === 1 && (await page.locator('.graph-svg path[data-role="annotation"]').count()) === 1, "a text box and an arrow (with a filled head) are added");
  const tx = async () => Number(await page.locator('.graph-svg text[data-role="annotation"]').getAttribute("x"));
  const x0 = await tx();
  const hit = await page.locator(".ann-hit").first().boundingBox();
  await page.mouse.move(hit.x + hit.width / 2, hit.y + hit.height / 2);
  await page.mouse.down();
  await page.mouse.move(hit.x + hit.width / 2 + 60, hit.y + hit.height / 2 + 20, { steps: 6 });
  await page.mouse.up();
  check((await tx()) > x0 + 10, "dragging a text box moves it");
  await page.locator(".ann-hit").first().dblclick();
  await page.locator(".popover textarea").fill("DC50 = 8 nM");
  check((await page.locator('.graph-svg text[data-role="annotation"]').innerHTML()) === "DC50 = 8 nM", "double-clicking a text box edits it");
  await page.keyboard.press("Escape");
  await page.screenshot({ path: `${out}/9-annotated.png` });

  // Shapes, callouts and symbols from the icon menus.
  const anns = () => page.locator(".ann-hit").count();
  const a0 = await anns();
  await pick("Shapes", "Shapes", "Ellipse");
  await pick("Shapes", "Callouts", "Rounded");
  await pick("Lines", "Double-headed arrow");
  check((await anns()) === a0 + 3, "an ellipse, a callout and a double-headed arrow are added from the menus");
  check((await page.locator(".end-handle").count()) === 2, "the new arrow is selected, with a handle at each end");
  await page.click("button.tool-btn[aria-label='Symbols']");
  await page.click(".tool-grid button[aria-label='micro']");
  check((await page.locator('.graph-svg text[data-role="annotation"]').allTextContents()).includes("µ"), "a symbol is added as a text box");
  await page.focus("button.tool-btn[aria-label='Shapes']");
  for (const key of ["ArrowDown", "ArrowDown", "ArrowRight", "Enter"]) await page.keyboard.press(key);
  check((await anns()) === a0 + 5, "the menus work from the keyboard");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Control+z");
  check((await anns()) === a0, "undo removes them again");

  // Column graph: label angle from the X axis options.
  await page.click(".navigator li:has(input[value='Target engagement']) >> nth=1");
  await page.locator(".axis-grab.xcat").dblclick();
  await page.click(".popover .seg button:has-text('90°')");
  check((await page.locator('.graph-svg [data-role="xaxis"] text[transform*="rotate(-90"]').count()) === 5, "X labels can be set to 90°");
  await page.keyboard.press("Escape");

  // Y axis in two segments, from the Y axis options.
  await page.locator(".axis-grab.y").dblclick({ position: { x: 6, y: 6 } });
  await page.selectOption(".popover select[aria-label='Gaps']", "slash");
  check((await page.locator('.graph-svg [data-role="axis-gap"]').count()) === 1, "choosing two segments breaks the Y axis");
  check((await page.locator('.graph-svg [data-role="axis-break"]').count()) === 2, "slash marks are drawn at both ends of the gap");
  await page.screenshot({ path: `${out}/9b-axis-gap.png` });
  await page.selectOption(".popover select[aria-label='Gaps']", "none");
  check((await page.locator('.graph-svg [data-role="axis-gap"]').count()) === 0, "one continuous axis again");
  await page.keyboard.press("Escape");

  // Layout tab: a page with every graph, rectangle selection, copy as vectors.
  await page.click(".tabs button:has-text('Layout')");
  await page.waitForSelector(".page-paper");
  const nGraphs = await page.locator(".navigator li:has(.nav-icon:has-text('◫'))").count();
  check((await page.locator(".item-hit").count()) === nGraphs, `new layout holds all ${nGraphs} graphs`);
  await pick("Page size");
  await page.fill("input[aria-label='Page width (mm)']", "120");
  await page.press("input[aria-label='Page width (mm)']", "Enter");
  const pw = (await page.locator(".page-paper").boundingBox()).width;
  check(Math.abs(pw - (120 * 72 / 25.4) * 1.6) < 3, `typing a page width resizes the page (${pw.toFixed(0)} px)`);
  await page.fill("input[aria-label='Page width (mm)']", "183");
  await page.press("input[aria-label='Page width (mm)']", "Enter");
  await page.keyboard.press("Escape");
  await pick("Arrange", "Line up in rows");
  await pick("Text", "Text box");
  const pc = await page.locator(".page-corner").boundingBox();
  const h0 = (await page.locator(".page-paper").boundingBox()).height;
  await page.mouse.move(pc.x + 6, pc.y + 6);
  await page.mouse.down();
  await page.mouse.move(pc.x + 6, pc.y + 66, { steps: 5 });
  await page.mouse.up();
  check((await page.locator(".page-paper").boundingBox()).height > h0 + 40, "dragging the page corner resizes the page");
  // Rectangle-select the first row.
  const paper = await page.locator(".page-paper").boundingBox();
  const first = await page.locator(".item-hit").first().boundingBox();
  await page.mouse.move(paper.x + 2, paper.y + paper.height - 3);
  await page.mouse.down();
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2, { steps: 8 });
  await page.screenshot({ path: `${out}/10-marquee.png` });
  await page.mouse.up();
  const nSel = await page.locator(".item-hit.on").count();
  check(nSel >= 1, `dragging a rectangle selected ${nSel} graph(s)`);
  await page.keyboard.press("Control+c");
  await page.waitForSelector(".toast:has-text('Copied')");
  const lclip = await page.evaluate(() => navigator.clipboard.readText());
  check(lclip.startsWith("<svg") && (lclip.match(/data-role="layout-graph"/g) ?? []).length === nSel, "Ctrl+C copies just the selected graphs as SVG");
  await page.keyboard.press("Escape");
  await page.screenshot({ path: `${out}/11-layout.png` });
  const [ldl] = await Promise.all([page.waitForEvent("download"), menu("File", "PDF (vector)")]);
  await ldl.saveAs(`${out}/layout.pdf`);
  const lpdf = readFileSync(`${out}/layout.pdf`).toString("latin1");
  check(lpdf.startsWith("%PDF") && !/\/Subtype\s*\/Image/.test(lpdf), "layout PDF export is vector");
  // ---- CSV import ----
  await page.keyboard.press("Escape");
  const csv = [
    ",Lymphocytes/Single Cells/Live | Freq. of Parent (%),Lymphocytes/Single Cells/Live/CD69+ | Freq. of Parent (%)",
    "Specimen_001_beads_1.fcs,95.1,2.1",
    "Specimen_002_beads_2.fcs,94.8,1.9",
    "Specimen_003_DrugA_1.fcs,80.2,35.5",
    "Specimen_004_DrugA_2.fcs,81.0,33.9",
    "Specimen_005_DrugB_1.fcs,70.4,50.2",
    "Specimen_006_DrugB_2.fcs,71.9,48.8",
    "Mean,82.2,28.7",
  ].join("\n");
  await page.locator(".drop-box input[type=file]").setInputFiles({ name: "flow_export.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.waitForSelector(".source-view");
  check(await page.locator(".import-modal").count() === 0, "a dropped file opens as a table to inspect, with no graph forced on it");
  check(await page.locator(".grid.inspect tbody tr").count() === 6, "the inspection table shows the six samples and leaves out the Mean row");
  check(await page.locator(".source-view .note:has-text('Left out: 1 summary row')").count() === 1, "the view says what cleaning left out");
  check(await page.locator(".grid.inspect tr.col-types th.numeric").count() === 2, "each column is labelled as numbers or text, with its range");
  const nProp = await page.locator(".suggestions .proposal:not(.custom)").count();
  check(nProp >= 1 && nProp <= 3, `the file view suggests ${nProp} graph(s) plus a set-it-up-myself option`);
  await page.screenshot({ path: `${out}/12a-inspect.png` });
  await page.click(".suggestions .proposal >> nth=0");
  await page.waitForSelector(".import-modal");
  const names = await page.locator(".group-name").evaluateAll((els) => els.map((e) => e.value));
  check(JSON.stringify(names) === JSON.stringify(["beads", "DrugA", "DrugB"]), `sample names are tidied and pooled (${names.join(", ")})`);
  check(await page.locator(".group-list li:first-child .tag:has-text('control')").count() === 1, "beads is detected as the control and listed first");
  check(await page.locator(".import-thumb svg").count() >= 1, "proposals show live graph previews");
  await page.fill("input[aria-label='Rename DrugA']", "Drug A");
  await page.press("input[aria-label='Rename DrugA']", "Enter");
  await page.waitForSelector("input[aria-label='Rename Drug A']");
  check(true, "a group can be renamed in the preview");
  await page.click(".undo-pair button[aria-label='Undo in this window']");
  await page.waitForSelector("input[aria-label='Rename DrugA']");
  check(true, "Undo reverses the rename");
  await page.click(".import-edit .seg button:has-text('Bar')");
  await page.screenshot({ path: `${out}/12-import.png` });
  await page.click(".import-modal button.primary:has-text('Create graph')");
  await page.waitForSelector(".graph-paper");
  check(await page.locator('.graph-svg [data-role="bar"]').count() === 3, "Create graph makes a bar graph with three groups");
  check(await page.locator(".navigator li.version").count() >= 1, "the Files panel lists the file and its version");
  await page.locator(".navigator li").filter({ has: page.locator(".nav-icon", { hasText: "▤" }) }).first().click();
  await page.waitForSelector(".source-view");
  check(await page.locator(".source-view").textContent().then((t) => t.includes("Specimen_001_beads_1.fcs")), "the original file is shown unchanged");
  await page.click(".navigator li.version");
  await page.click("button:has-text('Edit import')");
  await page.waitForSelector(".import-modal");
  check(await page.locator(".import-modal h2:has-text('Edit import')").count() === 1, "Edit import reopens the saved recipe");
  await page.click(".import-modal button:has-text('Cancel')");
  // A real drag-and-drop onto the window.
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], "second.csv", { type: "text/csv" }));
    window.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
    window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, "Time,A,B\n0,1,2\n1,2,3\n2,4,5\n3,8,9\n");
  await page.waitForSelector(".source-view h2:has-text('second.csv')");
  check(await page.locator(".suggestions .proposal:has-text('X')").count() >= 1, "dropping a file on the window opens it, and an ascending first column suggests X and Y");
  check(await page.locator(".drop-overlay").count() === 0, "the drop overlay goes away after the drop");
  // ---- Graph types, heat map, bar width dialog, assistant ----
  await menu("File", "Open example data");
  await page.click(".example-card:has-text('heat map')");
  await page.waitForSelector('.graph-svg [data-role="cell"]');
  check(await page.locator('.graph-svg [data-role="cell"]').count() === 24, "heat map example draws 6 × 4 cells");
  check(await page.locator('.graph-svg [data-role="cell-text"]').count() === 48, "each heat map cell shows the value and its percent of the column");
  await page.screenshot({ path: `${out}/13-heatmap.png` });
  await page.selectOption(".format select:near(:text('Second line'))", "foldControl");
  const t1 = await page.locator('.graph-svg [data-role="cell-text"]').nth(1).textContent();
  check(t1 === "1.0×", `fold change against the control column reads 1.0× in the control (${t1})`);
  await menu("Format", "Graph type");
  await page.waitForSelector(".gallery-card");
  check(await page.locator(".gallery-card .graph-thumb svg").count() === 8, "graph type gallery shows a picture for each of eight types");
  await page.click(".gallery-card:has-text('Violin plot')");
  await page.waitForSelector('.graph-svg [data-role="violin"]');
  check(true, "choosing Violin in the gallery redraws the graph as violins");
  await page.click(".type-strip button[aria-label='Bar graph']");
  await page.hover(".graph-svg");
  await page.dblclick(".bar-handle >> nth=0");
  await page.waitForSelector(".popover .width-options");
  await page.fill(".width-options input >> nth=0", "40");
  await page.press(".width-options input >> nth=0", "Enter");
  const w40 = await page.locator('.graph-svg [data-role="bar"]').first().getAttribute("width");
  await page.fill(".width-options input >> nth=0", "80");
  await page.press(".width-options input >> nth=0", "Enter");
  const w80 = await page.locator('.graph-svg [data-role="bar"]').first().getAttribute("width");
  check(Math.abs(Number(w80) / Number(w40) - 2) < 0.02, `typing a bar width as a percent sets every bar (${w40} → ${w80} pt)`);
  // ---- Value labels, point colour, separator options, tips ----
  await page.check(".format label:has-text('Show values above') input");
  check(await page.locator('.graph-svg [data-role="value-label"]').count() === 4, "values can be shown above each bar");
  await page.fill(".format .value-labels input[inputmode=decimal] >> nth=0", "0");
  await page.press(".format .value-labels input[inputmode=decimal] >> nth=0", "Enter");
  const vtext = await page.locator('.graph-svg [data-role="value-label"]').first().textContent();
  check(/^\d+$/.test(vtext), `the number of decimals can be set (${vtext})`);
  await page.click(".format .value-labels button:has-text('90°')");
  check((await page.locator('.graph-svg [data-role="value-label"]').first().getAttribute("transform"))?.includes("rotate(-90"), "value labels can be rotated");
  await page.check(".format label:has-text('Show individual points') input");
  await page.locator(".format input[aria-label='Point colour']").evaluate((el) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(el, "#ff0000");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  check(await page.locator('.graph-svg [data-role="point"][fill="#ff0000"]').count() > 0, "point colour can be set separately from the bars");
  await page.check(".format label:has-text('Line after the control group') input");
  const sepBox = await page.locator('.graph-svg [data-role="separator"]').first().evaluate((el) => [Number(el.getAttribute("y1")), Number(el.getAttribute("y2"))]);
  await page.hover(".graph-svg");
  await page.dblclick(".sep-grab >> nth=0");
  await page.waitForSelector(".popover .separator-options");
  await page.click(".popover .separator-options button:has-text('Dotted')");
  check(await page.locator('.graph-svg [data-role="separator"][stroke-dasharray]').count() >= 1 && sepBox[1] > sepBox[0], "double-clicking the control line opens its style options");
  await page.mouse.click(5, 880);
  check(await page.locator(".graph-caption:has-text('Click a group')").count() === 0, "the how-to text no longer sits under the graph");
  await menu("Help", "Mouse and keyboard tips");
  await page.waitForSelector(".modal.tips");
  check(true, "Help holds the mouse and keyboard tips");
  await page.click(".modal.tips button:has-text('Close')");
  await page.screenshot({ path: `${out}/15-values.png` });
  // ---- Graph types that need the other kind of table: offered, explained, converted, undoable ----
  const navCount = () => page.locator(".navigator .nav-name").count();
  const tablesBefore = await navCount();
  await page.locator(".navigator .nav-name").evaluateAll((els) => els.find((e) => e.value === "Graph 1")?.focus());
  await page.waitForSelector(".type-strip");
  const kindBefore = await page.locator(".type-strip button.on").getAttribute("aria-label");
  await page.click(".type-strip button[aria-label='XY points']");
  await page.waitForSelector(".convert-modal");
  check((await page.locator(".convert-modal h2").innerText()).includes("needs an XY table"), "picking XY for a column table explains what it needs instead of blocking it");
  check((await page.locator(".convert-options input[type=radio]").count()) === 2, "two ways to arrange the data are offered");
  check((await page.locator(".convert-preview .mini-table").count()) === 1 && (await page.locator(".convert-preview .graph-thumb svg").count()) === 1, "the conversion shows a table and graph preview");
  await page.click(".convert-options label:has-text('Each group as a data set')");
  await page.waitForSelector(".convert-preview .mini-table th:has-text('Row')");
  check(true, "choosing another arrangement updates the preview");
  await page.screenshot({ path: `${out}/16-convert.png` });
  await page.click(".convert-modal button:has-text('Convert and draw graph')");
  await page.waitForSelector('.graph-svg [data-role="point"]');
  check(await page.locator(".type-strip button.on[aria-label='XY points']").count() === 1 && (await navCount()) > tablesBefore, "the graph is redrawn as XY points from a new linked table");
  await page.click(".type-strip button[aria-label='Bar graph']");
  check(await page.locator(".convert-modal").count() === 1, "going back to bars from the XY table offers conversion again");
  await page.click(".convert-modal button:has-text('Cancel')");
  await page.locator(".navigator .nav-name").evaluateAll((els) => els.find((e) => (e.value ?? "").endsWith("(as XY table)"))?.focus());
  await page.waitForSelector(".import-banner:has-text('Converted from')");
  check((await page.locator(".import-banner select[aria-label='Arrangement'] option").count()) === 2 && (await page.locator(".import-banner button:has-text('Rebuild from original')").count()) === 1, "the new table says where it came from and can be rearranged or rebuilt");
  await page.screenshot({ path: `${out}/16b-converted-table.png` });
  await page.locator(".navigator .nav-name").evaluateAll((els) => els.find((e) => e.value === "Graph 1")?.focus());
  await page.click(".toolbar button[aria-label='Undo']");
  await page.waitForSelector(`.type-strip button.on[aria-label='${kindBefore}']`, { timeout: 5000 });
  check((await navCount()) === tablesBefore, "one undo removes the converted table and restores the graph as it was");
  await page.click(".assistant-fab");
  await page.waitForSelector(".assistant-panel");
  check(await page.locator(".assistant-panel button:has-text('Turn on the assistant')").count() === 1, "the assistant opens from the bottom-right button and is off until turned on");
  await page.click(".assistant-panel button[aria-label='Minimise the assistant']");
  check(await page.locator(".assistant-fab").count() === 1, "the assistant minimises back to its button");
  await page.screenshot({ path: `${out}/14-menus.png` });
  check(errors.length === 0, `no errors in the page console${errors.length ? ": " + errors.join(" | ") : ""}`);
} finally {
  await browser.close();
  server.kill();
}
