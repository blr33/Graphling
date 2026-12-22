// End-to-end test of opening saved projects (from the welcome window, by dropping, and from
// Finder or Explorer) and of the tabs they open in. The desktop shell is imitated; its own part
// is tested in lib.rs.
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
        core: { invoke: async (cmd) => (cmd === "take_opened_files" ? window.waiting.splice(0) : cmd === "save_file" ? window.saveAs ?? null : null) },
        event: { listen: async (_name, f) => ((window.fileOpened = f), () => {}) },
      };
    }, files);
  await page.goto(url);
  return page;
};
const drawing = (page) => page.locator(".graph-svg svg").first().innerHTML();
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

  // A second file opens in its own tab, and each tab keeps its own changes, place and undo.
  const again = (f) => page.evaluate((x) => (window.waiting.push(x), window.fileOpened()), f);
  const tabs = () => page.locator(".project-name").allInnerTexts();
  const front = () => page.locator(".project-tab.on .project-name").innerText();
  const unsaved = () => page.locator(".project-tab.unsaved .project-name").allInnerTexts();
  const tab = (name) => page.click(`.project-name:text-is('${name}')`);
  await again({ ...file, name: "Second.graphling" });
  await page.waitForSelector(".project-name:text-is('Second')");
  check((await tabs()).join() === "Engagement,Second" && (await front()) === "Second" && !(await unsaved()).length, "a second project opens in a new tab, in front");
  await page.click(".tabs button:has-text('Data')");
  await tab("Engagement");
  check((await page.locator(".tabs button.on").innerText()) === "Graph" && (await drawing(page)) === want, "the first tab is where it was left");
  await menu(page, "Format", "Science");
  const changed = await drawing(page);
  check(changed !== want && (await unsaved()).join() === "Engagement", "a change marks only its own tab as unsaved");
  await page.keyboard.press("Control+Tab");
  check((await front()) === "Second" && (await page.locator(".tabs button.on").innerText()) === "Data", "Ctrl+Tab goes to the next tab, which is where it was left");
  await page.click(".tabs button:has-text('Graph')");
  check((await drawing(page)) === want && (await page.locator("button[aria-label='Undo']").isDisabled()), "the change and its undo stay in the first tab");
  await again(file);
  await page.waitForTimeout(300);
  check((await tabs()).length === 2 && (await front()) === "Engagement" && (await drawing(page)) === changed, "opening a file that is already open goes to its tab and keeps the changes there");
  await page.screenshot({ path: `${out}/o3-tabs.png` });

  // Closing asks only about unsaved changes, and a cancelled save keeps the tab.
  const ask = "[aria-label='Unsaved changes']";
  await tab("Second");
  await page.click("button[aria-label='Close Engagement']");
  await page.waitForSelector(ask);
  check((await front()) === "Engagement", "closing a changed project brings it forward and asks");
  await page.screenshot({ path: `${out}/o4-unsaved.png` });
  await page.click(`${ask} button:has-text('Save…')`);
  await page.waitForTimeout(200);
  check((await page.locator(ask).count()) === 1 && (await tabs()).length === 2, "if the save is cancelled, the tab stays");
  await page.keyboard.press("Escape");
  await page.evaluate(() => (window.saveAs = "Figure 2.graphling"));
  await page.keyboard.press("Control+s");
  await page.waitForSelector(".project-name:text-is('Figure 2')");
  check(!(await unsaved()).length, "saving names the tab after the file");
  await page.keyboard.press("Control+w");
  await page.waitForTimeout(200);
  check((await tabs()).join() === "Second" && !(await page.locator(ask).count()), "a saved project closes without a question");

  // A new project gets a tab of its own.
  await page.click("button[aria-label='New or existing project']");
  await page.click("button.primary:has-text('Create')");
  await page.waitForSelector(".project-name:text-is('Untitled')");
  check((await tabs()).join() === "Second,Untitled" && (await unsaved()).join() === "Untitled", "a new project opens in a new tab");

  // Reopening the app brings the tabs back.
  await page.evaluate(() => sessionStorage.setItem("relaunched", "1"));
  await page.addInitScript(() => sessionStorage.getItem("relaunched") && (window.waiting = []));
  await page.reload();
  await page.click("button:has-text('Continue last 2 projects')");
  check((await tabs()).join() === "Second,Untitled" && (await front()) === "Untitled" && (await unsaved()).join() === "Untitled", "Continue brings back every tab after a restart");
  await page.addInitScript((f) => (window.waiting = [f]), { ...file, name: "Third.graphling" });
  await page.reload();
  await page.waitForSelector(".project-name:text-is('Third')");
  check((await tabs()).join() === "Untitled,Third" && (await front()) === "Third" && !(await page.locator(".start").count()), "launching with a file keeps last time's unsaved project in a tab behind it");
  await page.click("button[aria-label='Close Third']");
  await page.click("button[aria-label='Close Untitled']");
  await page.click(`${ask} button:has-text('Don’t save')`);
  await page.waitForSelector(".welcome-open");
  check(!(await page.locator(".project-tab").count()), "closing the last project returns to the welcome window");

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
