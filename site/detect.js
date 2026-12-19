// Works out which installer fits the visitor's computer.
// Returns { os: "mac" | "windows" | "linux" | "mobile" | "unknown", arch: "arm" | "x86" | "unknown" }.
// Exported for the test in e2e/detect.test.mjs; the page uses window.detectComputer.

function osFromUA(ua, platform) {
  const s = `${ua} ${platform}`;
  if (/iPhone|iPad|iPod|Android/i.test(s)) return "mobile";
  if (/Mac/i.test(s)) return "mac";
  if (/Win/i.test(s)) return "windows";
  if (/Linux|X11|CrOS/i.test(s)) return "linux";
  return "unknown";
}

/** Reads the graphics chip name, which on Macs reveals Apple Silicon ("Apple M1") or Intel. */
function gpuName() {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const ext = gl && gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
  } catch {
    return "";
  }
}

function archFromGpu(name) {
  if (/Apple M\d/i.test(name)) return "arm";
  if (/Intel|AMD|Radeon|NVIDIA/i.test(name)) return "x86";
  // Safari reports just "Apple GPU" on every Mac, so it cannot tell.
  return "unknown";
}

async function detectComputer(nav = navigator, gpu = gpuName) {
  const data = nav.userAgentData;
  const os = osFromUA(nav.userAgent || "", (data && data.platform) || nav.platform || "");
  let arch = "unknown";
  // Chrome, Edge and other Chromium browsers report the processor type directly.
  if (data && typeof data.getHighEntropyValues === "function") {
    try {
      const v = await data.getHighEntropyValues(["architecture"]);
      if (v.architecture === "arm") arch = "arm";
      else if (v.architecture === "x86") arch = "x86";
    } catch {
      /* not available */
    }
  }
  if (os === "mac" && arch === "unknown") arch = archFromGpu(gpu());
  return { os, arch };
}

if (typeof window !== "undefined") window.detectComputer = detectComputer;
if (typeof module !== "undefined") module.exports = { detectComputer, osFromUA, archFromGpu };
