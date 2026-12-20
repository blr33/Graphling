import { describe, expect, it } from "vitest";
import { COLORBLIND_SAFE, feColorMatrix, simulate } from "../src";

describe("colour-vision preview", () => {
  it("keeps white and black, and greys stay grey", () => {
    for (const m of ["protanopia", "deuteranopia", "tritanopia", "grayscale"] as const) {
      expect(simulate("#ffffff", m)).toMatch(/^#f[c-f]f[c-f]f[c-f]$/);
      expect(simulate("#000000", m)).toBe("#000000");
    }
    expect(simulate("#ff0000", "grayscale")).toBe("#7f7f7f");
  });

  it("red and green look alike to someone with deuteranopia", () => {
    const r = simulate("#d62728", "deuteranopia");
    const g = simulate("#2ca02c", "deuteranopia");
    const diff = [1, 3, 5].map((i) => Math.abs(parseInt(r.slice(i, i + 2), 16) - parseInt(g.slice(i, i + 2), 16)));
    expect(Math.max(...diff)).toBeLessThan(80);
  });

  it("flags palettes by computation", () => {
    expect(COLORBLIND_SAFE.has("Colorblind safe")).toBe(true);
    expect(COLORBLIND_SAFE.has("Viridis")).toBe(true);
    expect(COLORBLIND_SAFE.has("Pastel")).toBe(false);
  });

  it("builds an SVG colour matrix", () => {
    expect(feColorMatrix("grayscale").split(" ")).toHaveLength(20);
  });
});
