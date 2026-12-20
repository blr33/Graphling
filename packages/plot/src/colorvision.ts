// Colour-vision previews and a check of which palettes stay distinguishable.
// Simulation matrices: Machado, Oliveira & Fernandes (2009), severity 1.0, applied to
// linear RGB. The preview and palette check were suggested by SigCurve (MIT).

import { palette, paletteSwatches, PALETTES } from "./style";

export type VisionMode = "normal" | "protanopia" | "deuteranopia" | "tritanopia" | "grayscale";

export const VISION_MODES: { mode: VisionMode; label: string }[] = [
  { mode: "normal", label: "Normal colour vision" },
  { mode: "deuteranopia", label: "Deuteranopia (no green cones, most common)" },
  { mode: "protanopia", label: "Protanopia (no red cones)" },
  { mode: "tritanopia", label: "Tritanopia (no blue cones, rare)" },
  { mode: "grayscale", label: "Grayscale (black-and-white printing)" },
];

export const VISION_MATRICES: Record<Exclude<VisionMode, "normal">, number[][]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
  grayscale: [
    [0.2126, 0.7152, 0.0722],
    [0.2126, 0.7152, 0.0722],
    [0.2126, 0.7152, 0.0722],
  ],
};

/** The 4×5 matrix for an SVG feColorMatrix (which works in linear RGB by default). */
export function feColorMatrix(mode: Exclude<VisionMode, "normal">): string {
  return VISION_MATRICES[mode].map((r) => [...r, 0, 0].join(" ")).join(" ") + " 0 0 0 1 0";
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

function hexToLinear(hex: string): number[] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [0, 2, 4].map((i) => toLinear(parseInt(h.slice(i, i + 2), 16) / 255));
}

/** A colour as someone with the given colour vision would see it. */
export function simulate(hex: string, mode: VisionMode): string {
  const lin = hexToLinear(hex);
  const out = mode === "normal" ? lin : VISION_MATRICES[mode].map((row) => clamp(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]));
  return "#" + out.map((v) => Math.round(clamp(toSrgb(v)) * 255).toString(16).padStart(2, "0")).join("");
}

function lab(hex: string): number[] {
  const [r, g, b] = hexToLinear(hex);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** Smallest colour difference (CIE76 ΔE) between any two colours. */
export function minDifference(colors: string[]): number {
  let m = Infinity;
  const L = colors.map(lab);
  for (let i = 0; i < L.length; i++)
    for (let j = i + 1; j < L.length; j++) m = Math.min(m, Math.hypot(L[i][0] - L[j][0], L[i][1] - L[j][1], L[i][2] - L[j][2]));
  return m;
}

/**
 * True when the palette's first `count` colours stay clearly different (CIE76 ΔE ≥ 12) for
 * people with any of the three kinds of colour blindness. Computed, not asserted.
 */
export function colorblindSafe(paletteName: string, count = 5, threshold = 12): boolean {
  const fills = palette(paletteName).fills;
  const sw = paletteSwatches(paletteName, fills ? Math.min(count, fills.length) : count);
  return (["protanopia", "deuteranopia", "tritanopia"] as const).every((m) => minDifference(sw.map((c) => simulate(c, m))) >= threshold);
}

export const COLORBLIND_SAFE = new Set(PALETTES.filter((p) => colorblindSafe(p.name)).map((p) => p.name));
