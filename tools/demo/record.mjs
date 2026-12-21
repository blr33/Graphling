// Records the README demo: a scripted Graphling walkthrough with a drawn cursor and captions.
// Usage: npm run build && (cd apps/app && npx vite preview --port 4173 &)
//        node tools/demo/record.mjs && python3 tools/demo/build.py
//        ffmpeg -f concat -safe 0 -i /tmp/demo/list.txt -vf "fps=30,format=yuv420p" -c:v libx264 -crf 20 assets/demo.mp4
// Then make assets/demo.gif from the mp4 (10 fps, 960 px wide, palettegen/paletteuse).
import { chromium } from "playwright-core";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
const OUT = "/tmp/demo/rec"; rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT);
const W = 1280, H = 800, DPR = 1.5;
const b = await chromium.launch({ executablePath: process.env.CHROME ?? "/opt/pw-browsers/chromium" });
const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://localhost:4173" });
const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(e.message));
await page.addInitScript(() => {
  addEventListener("DOMContentLoaded", () => {
    const st = document.createElement("style");
    st.textContent = `#fc{position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
    .fr{position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:3px solid #ff6b57;z-index:2147483646;pointer-events:none;animation:fr .5s ease-out forwards}
    @keyframes fr{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}
    #cap{position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(12px);background:rgba(15,23,42,.92);color:#fff;font:600 20px/1.3 Inter,system-ui,sans-serif;padding:12px 24px;border-radius:12px;z-index:2147483645;pointer-events:none;opacity:0;transition:opacity .35s,transform .35s;white-space:nowrap;box-shadow:0 6px 24px rgba(0,0,0,.25)}
    #cap.on{opacity:1;transform:translateX(-50%) translateY(0)}
    #card{position:fixed;inset:0;z-index:2147483644;background:#0f1b33;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;color:#fff;font-family:Inter,system-ui,sans-serif;transition:opacity .6s}
    #card img{height:96px} #card h2{margin:0;font-size:30px;font-weight:600} #card p{margin:0;font-size:20px;color:#b8c4dc}`;
    document.head.appendChild(st);
    const c = document.createElement("div"); c.id = "fc";
    c.innerHTML = `<svg viewBox="0 0 26 26" width="26" height="26"><path d="M3 2 L3 21 L8 16.5 L11.5 24 L14.5 22.6 L11 15.3 L17.5 15.3 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
    document.body.appendChild(c);
    addEventListener("pointermove", (e) => (c.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`), true);
    addEventListener("pointerdown", (e) => { const r = document.createElement("div"); r.className = "fr"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px"; document.body.appendChild(r); setTimeout(() => r.remove(), 600); }, true);
    const cap = document.createElement("div"); cap.id = "cap"; document.body.appendChild(cap);
    window.__cap = (t) => { if (!t) { cap.classList.remove("on"); return; } cap.textContent = t; cap.classList.add("on"); };
    window.__card = (html) => { let k = document.getElementById("card"); if (!html) { if (k) { k.style.opacity = 0; setTimeout(() => k.remove(), 650); } return; } if (!k) { k = document.createElement("div"); k.id = "card"; document.body.appendChild(k); } k.innerHTML = html; k.style.opacity = 1; };
  });
});

// Screencast capture with timestamps.
const cdp = await ctx.newCDPSession(page);
const frames = [];
cdp.on("Page.screencastFrame", async (f) => {
  const i = frames.length; const name = `f${String(i).padStart(5, "0")}.jpg`;
  writeFileSync(`${OUT}/${name}`, Buffer.from(f.data, "base64"));
  frames.push({ name, t: f.metadata.timestamp });
  await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
});

const sleep = (ms) => page.waitForTimeout(ms);
let cx = W / 2, cy = H / 2;
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
async function move(x, y, ms = 600) {
  const n = Math.max(8, Math.round(ms / 16)); const x0 = cx, y0 = cy;
  const bend = (Math.random() - 0.5) * 0.15 * Math.hypot(x - x0, y - y0);
  for (let i = 1; i <= n; i++) {
    const t = ease(i / n); const arc = Math.sin(Math.PI * t) * bend;
    const dx = x - x0, dy = y - y0, L = Math.hypot(dx, dy) || 1;
    await page.mouse.move(x0 + dx * t - (dy / L) * arc, y0 + dy * t + (dx / L) * arc);
    await sleep(16);
  }
  cx = x; cy = y;
}
async function center(sel, fx = 0.5, fy = 0.5) { const bb = await page.locator(sel).first().boundingBox(); if (!bb) throw new Error("no box " + sel); return [bb.x + bb.width * fx, bb.y + bb.height * fy]; }
async function click(sel, opt = {}) { const [x, y] = await center(sel, opt.fx, opt.fy); await move(x, y, opt.ms ?? 650); await sleep(120); await page.mouse.down(); await sleep(70); await page.mouse.up(); await sleep(opt.after ?? 350); }
async function pick(menu, item, opt = {}) { await click(`button.tool-btn[aria-label='${menu}']`); await click(`.tool-popup .tool-row > button:has(.menu-label:text-is('${item}'))`, opt); }
async function dbl(sel, opt = {}) { const [x, y] = await center(sel, opt.fx, opt.fy); await move(x, y, opt.ms ?? 650); await sleep(150); await page.mouse.dblclick(x, y, { delay: 60 }); await sleep(opt.after ?? 500); }
async function drag(x1, y1, x2, y2, ms = 900) { await move(x1, y1); await sleep(150); await page.mouse.down(); await sleep(120); await move(x2, y2, ms); await sleep(150); await page.mouse.up(); cx = x2; cy = y2; await sleep(300); }
const cap = (t) => page.evaluate((t) => window.__cap(t), t);
const card = (h) => page.evaluate((h) => window.__card(h), h);
const shot = () => {};

await page.goto("http://localhost:4173/"); await page.waitForSelector(".start");
const logo = "data:image/svg+xml;base64," + Buffer.from(await (await import("node:fs")).promises.readFile(new URL("../../assets/logo-dark.svg", import.meta.url))).toString("base64");
await card(`<img src="${logo}"><h2>Free, open-source graphing and statistics</h2><p>A one-minute tour</p>`);
await page.mouse.move(cx, cy);
await sleep(400);
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
const T0 = Date.now(); const mark = (l) => console.log(((Date.now() - T0) / 1000).toFixed(1) + "s", l);
await sleep(2300); await card(null); await sleep(600);

// 1. Start screen
mark("start");
await cap("1. Pick your data, your graph and a journal style");
await move(...(await center(".type-card:has-text('Column')")), 700); await sleep(300);
await click(".start button:has-text('Bar graph with points')", { ms: 800, after: 500 });
await move(...(await center(".start button:has-text('Nature')")), 600); await sleep(500);
await click("button.primary:has-text('Create')", { after: 900 });
await page.waitForSelector(".graph-paper");

// 2. Open a richer example in one click
mark("examples");
await cap("2. Or open a ready-made example");
await click("button:has-text('Examples')", { after: 700 });
await click(".example-card:has-text('Target engagement')", { after: 700 });
await page.waitForSelector('.graph-svg [data-role="bracket"]');
await click(".seg button:has-text('Bar')", { after: 500 });
// zoom in so the graph fills the screen
await pick("Zoom", "150%", { after: 300 });
await cap("Statistics and significance brackets update live");
await move(700, 420, 700); await sleep(1100);
await shot("s2");

// 3. Drag a bar edge: all bars change
mark("barwidth");
await cap("3. Drag any bar's edge: every bar changes width together");
await move(...(await center(".graph-paper", 0.5, 0.6)), 400); await sleep(300);
const hb = await page.locator(".bar-handle").nth(2).boundingBox();
await drag(hb.x + hb.width / 2, hb.y + hb.height * 0.5, hb.x + hb.width / 2 + 22, hb.y + hb.height * 0.5, 900);
await sleep(300);
await drag(cx, cy, cx - 10, cy, 600);
await sleep(600);

// 4. Drag the Y axis to rescale
mark("yaxis drag");
await cap("4. Drag the axis to rescale it");
const ay = await page.locator(".axis-grab.y").boundingBox();
await drag(ay.x + ay.width * 0.55, ay.y + ay.height * 0.35, ay.x + ay.width * 0.55, ay.y + ay.height * 0.52, 900);
await sleep(500);

// 5. Double-click the axis
mark("axis dbl");
await cap("5. Double-click an axis for its options");
await dbl(".axis-grab.y", { fx: 0.4, fy: 0.25, after: 700 });
await page.waitForSelector(".popover");
const tick = ".popover label:has-text('Major tick interval') input";
await click(tick, { after: 200 });
await page.keyboard.press("Control+a"); await page.keyboard.type("25", { delay: 110 }); await page.keyboard.press("Enter"); await sleep(600);
await click(".popover button:has-text('+ Add line')", { after: 500 });
await page.selectOption(".popover .ref-line-row select", "dashed"); await sleep(500);
await shot("s5");
await move(cx + 300, cy + 330, 600); await page.mouse.click(cx, cy); await sleep(400);
const rb = await page.locator(".ref-grab.y").boundingBox();
await cap("Reference lines drag into place");
await drag(rb.x + rb.width * 0.6, rb.y + rb.height / 2, rb.x + rb.width * 0.6, rb.y + rb.height / 2 + 75, 1000);
await sleep(500);

// 6. Title
mark("title");
await cap("6. Add a title and type it in place");
await click(".graph-tools button:has-text('+ Title'), button:has-text('+ Title')", { after: 500 });
await dbl(".title-grab", { after: 500 });
await page.keyboard.press("Control+a"); await page.keyboard.type("Target engagement in cells", { delay: 65 }); await sleep(500);
await page.keyboard.press("Escape"); await sleep(500);
await shot("s6");

// 7. Recolor
mark("recolor");
await cap("7. Select every group, then recolor in one click");
await click('.graph-svg [data-series] >> nth=1', { after: 300 });
await page.keyboard.press("Control+a"); await sleep(700);
await pick("Colour palette", "Viridis, reversed", { after: 700 });
await move(cx - 500, cy + 80, 700); await page.mouse.click(cx, cy); await sleep(300);

// 9. Annotate
mark("annotate");
await cap("8. Add text or arrows and drag them into place");
await pick("Text", "Text box", { after: 400 });
const hit = await page.locator(".ann-hit").last().boundingBox();
const ya = await page.locator(".axis-grab.y").boundingBox();
await drag(hit.x + hit.width / 2, hit.y + hit.height / 2, ya.x + ya.width + 150, ya.y + ya.height * 0.12, 800);
await dbl(".ann-hit >> nth=-1", { after: 400 });
await page.locator(".popover textarea").fill(""); await page.locator(".popover textarea").pressSequentially("n = 4 replicates", { delay: 60 });
await page.keyboard.press("Escape"); await sleep(600);
await shot("s9");

// 10. Layout + copy
mark("layout");
await cap("9. Arrange figures on a page, then copy straight into Illustrator");
await click(".tabs button:has-text('Layout')", { after: 800 });
await page.waitForSelector(".page-paper");
await pick("Arrange", "Line up in rows", { after: 800 });
const paper = await page.locator(".page-paper").boundingBox();
await drag(paper.x + 6, paper.y + 6, paper.x + paper.width - 10, paper.y + paper.height - 10, 1000);
await sleep(500); await cap(null); await sleep(300); await page.keyboard.press("Control+c"); await sleep(2200);
await shot("s10");
await cap(null); await sleep(400);

mark("end");
await card(`<img src="${logo}"><h2>Free and open source for Mac, Windows and Linux</h2><p>github.com/blr33/Graphling</p>`);
await sleep(3500);
await cdp.send("Page.stopScreencast");
mark("done");
writeFileSync(`${OUT}/frames.json`, JSON.stringify(frames));
console.log("frames", frames.length, "errors", errs);
await b.close();
