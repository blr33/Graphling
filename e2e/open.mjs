// End-to-end test of opening saved projects: from the welcome window, by dropping, and from
// Finder or Explorer (the desktop shell is imitated; its own part is tested in lib.rs).
// Usage: npm run build && node e2e/open.mjs <chrome-path> <out-dir>
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const chromePath = process.argv[2] ?? "/usr/bin/google-chrome";
const out = process.argv[3] ?? "/tmp/graphling-shots";
const url = "http://localhost:4175/";
const server = spawn("npx", ["vite", "preview", "--port", "4175", "--strictPort"], { cwd: "apps/app", stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: chromePath, args: ["--no-sandbox"] });
const errors = [];
const check = (cond, msg) => {
  if (!cond) throw new Error("FAILED: " + msg);
  console.log("ok  " + msg);
};
/** A window with its own storage. With `files`, it acts as the desktop app launched with those files. */
const open = async (files) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  if (files)
    await page.addInitScript((initial) => {
      window.waiting = initial;
      window.__TAURI__ = {
        core: { invoke: async (cmd) => (cmd === "take_opened_files" ? window.waiting.splice(0) : cmd === "save_file" ? false : null) },
        event: { listen: async (_name, f) => ((window.fileOpened = f), () => {}) },
      };
    }, files);
  await page.goto(url);
  return page;
};
const drawing = (page) => page.locator(".graph-svg svg").first().innerHTML();
const points = (page) => page.locator('.graph-svg [data-role="point"]').count();
const menu = async (page, name, item) => {
  await page.click(`.menubar .menu > button:text-is('${name}')`);
  await page.click(`.menu-list button:has-text('${item}')`);
};

try {
  // Save an example, then open that file in fresh windows.
  let page = await open();
  await page.waitForSelector(".welcome-open");
  await page.screenshot({ path: `${out}/o1-welcome.png` });
  await page.click(".welcome-link:has-text('Example datasets')");
  await page.click(".example-card:has-text('Target engagement')");
  await page.waitForSelector('.graph-svg [data-role="bracket"]');
  const want = await drawing(page);
  const [download] = await Promise.all([page.waitForEvent("download"), menu(page, "File", "Save…")]);
  await download.saveAs(`${out}/Engagement.graphling`);
  const text = readFileSync(`${out}/Engagement.graphling`, "utf8");
  const file = { name: "Engagement.graphling", text, error: null };
  const upload = { name: file.name, mimeType: "application/json", buffer: Buffer.from(text) };

  page = await open();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click(".welcome-open")]);
  await chooser.setFiles(upload);
  await page.waitForSelector(".graph-paper");
  check((await page.locator(".start").count()) === 0 && (await drawing(page)) === want, "Open existing file on the welcome window opens the project, drawn as it was saved");

  page = await open();
  await page.waitForSelector(".start");
  const drop = (name, body) =>
    page.evaluate(([n, b]) => {
      const d = new DataTransfer();
      d.items.add(new File([b], n));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: d, cancelable: true }));
    }, [name, body]);
  await drop(file.name, text);
  await page.waitForSelector(".graph-paper");
  check((await page.locator(".start").count()) === 0 && (await drawing(page)) === want, "a project dropped on the window opens");

  page = await open([file]);
  await page.waitForSelector(".graph-paper");
  check((await page.locator(".start").count()) === 0 && (await drawing(page)) === want, "double-clicking a project launches straight into it, with no new-project window");
  await page.screenshot({ path: `${out}/o2-opened.png` });

  // A second file while the first is open and unchanged: no question.
  const again = (f) => page.evaluate((x) => (window.waiting.push(x), window.fileOpened()), f);
  await again({ ...file, name: "Second.graphling" });
  await page.waitForTimeout(300);
  check((await page.locator("[aria-label='Unsaved changes']").count()) === 0, "opening another project over an unchanged one does not ask anything");

  // After a change, it asks; cancelling the save dialog keeps the work.
  const before = await points(page);
  await menu(page, "File", "Open example data");
  await page.click(".example-card >> nth=0");
  await page.waitForTimeout(300);
  await again(file);
  await page.waitForSelector("[aria-label='Unsaved changes']");
  await page.screenshot({ path: `${out}/o3-unsaved.png` });
  await page.click("[aria-label='Unsaved changes'] button:has-text('Save…')");
  await page.waitForTimeout(200);
  check((await page.locator("[aria-label='Unsaved changes']").count()) === 1, "unsaved changes are kept if the save is cancelled");
  await page.click("[aria-label='Unsaved changes'] button:has-text('Don’t save')");
  await page.waitForTimeout(300);
  check((await points(page)) === before && (await drawing(page)) === want, "Don't save opens the new project");

  page = await open([]);
  await page.waitForSelector(".welcome-open");
  check(true, "launching the desktop app without a file shows the welcome window");
  page = await open([{ name: "bad.graphling", text: "{", error: null }]);
  await page.waitForSelector(".start");
  check(/Could not open bad\.graphling/.test(await page.locator(".toast").innerText()), "a damaged file is reported, with the welcome window behind it");

  check(errors.length === 0, `no errors on the page${errors.length ? ": " + errors.join(" | ") : ""}`);
} finally {
  await browser.close();
  server.kill();
}
