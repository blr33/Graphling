import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// detect.js is a plain browser script; load it the way a CommonJS module would be.
const mod: { exports: Record<string, unknown> } = { exports: {} };
new Function("module", readFileSync(new URL("../site/detect.js", import.meta.url), "utf8"))(mod);
const detectComputer = mod.exports.detectComputer as (nav: unknown, gpu: () => string) => Promise<{ os: string; arch: string }>;

const SAFARI_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";

const chromium = (ua: string, platform: string, architecture: string) => ({
  userAgent: ua,
  platform,
  userAgentData: { platform, getHighEntropyValues: async () => ({ architecture }) },
});

describe("download page computer detection", () => {
  it("Chrome on an Apple Silicon Mac", async () => expect(await detectComputer(chromium(CHROME_MAC, "macOS", "arm"), () => "")).toEqual({ os: "mac", arch: "arm" }));
  it("Chrome on an Intel Mac", async () => expect(await detectComputer(chromium(CHROME_MAC, "macOS", "x86"), () => "")).toEqual({ os: "mac", arch: "x86" }));
  it("Firefox on an Apple Silicon Mac, from the graphics chip", async () =>
    expect(await detectComputer({ userAgent: SAFARI_MAC.replace("Safari", "Firefox"), platform: "MacIntel" }, () => "Apple M2 Pro")).toEqual({ os: "mac", arch: "arm" }));
  it("Firefox on an Intel Mac, from the graphics chip", async () =>
    expect(await detectComputer({ userAgent: SAFARI_MAC, platform: "MacIntel" }, () => "Intel(R) Iris(TM) Plus Graphics")).toEqual({ os: "mac", arch: "x86" }));
  it("Safari, which hides the chip, falls back to the universal build", async () =>
    expect(await detectComputer({ userAgent: SAFARI_MAC, platform: "MacIntel" }, () => "Apple GPU")).toEqual({ os: "mac", arch: "unknown" }));
  it("Windows", async () => expect((await detectComputer(chromium(CHROME_WIN, "Windows", "x86"), () => "")).os).toBe("windows"));
  it("Linux", async () => expect((await detectComputer({ userAgent: FIREFOX_LINUX, platform: "Linux x86_64" }, () => "")).os).toBe("linux"));
  it("iPhone is not mistaken for a Mac", async () => expect((await detectComputer({ userAgent: IPHONE, platform: "iPhone" }, () => "Apple GPU")).os).toBe("mobile"));
});
