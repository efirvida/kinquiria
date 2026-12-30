/** How the numbers of a picture become light: between two of them, by one of the curves that astronomers use. */
import { RAMP } from "../shared/ramp.ts";

export type Curve = "linear" | "sqrt" | "log" | "asinh";
export type Tint = "greys" | "dark" | "viridis";
export const CURVES: readonly Curve[] = ["linear", "sqrt", "log", "asinh"];
export const TINTS: readonly Tint[] = ["greys", "dark", "viridis"];

/** From the darkest to the brightest. */
export const COLOURS: Readonly<Record<Tint, readonly string[]>> = {
  greys: ["#000000", "#ffffff"],
  dark: ["#ffffff", "#000000"],
  viridis: RAMP,
};

/** The same curves, with the same numbers, as SAOImage DS9: a picture looks here as it does there. */
const CURVE: Readonly<Record<Curve, (part: number) => number>> = {
  linear: (part) => part,
  sqrt: Math.sqrt,
  log: (part) => Math.log(1000 * part + 1) / Math.log(1001),
  asinh: (part) => Math.asinh(10 * part) / Math.asinh(10),
};

const STEPS = 1024;
/** Red, green, blue and how solid, of each step from the darkest to the brightest. */
function table(curve: Curve, tint: Tint): Uint32Array {
  const parts = COLOURS[tint].map((colour) =>
    [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16)),
  );
  const bytes = new Uint8ClampedArray(STEPS * 4);
  for (let n = 0; n < STEPS; n++) {
    const at = CURVE[curve](n / (STEPS - 1)) * (parts.length - 1);
    const before = Math.min(parts.length - 2, Math.floor(at));
    const [from = [], to = []] = [parts[before], parts[before + 1]];
    for (let c = 0; c < 3; c++)
      bytes[4 * n + c] = (from[c] ?? 0) + ((to[c] ?? 0) - (from[c] ?? 0)) * (at - before);
    bytes[4 * n + 3] = 255;
  }
  return new Uint32Array(bytes.buffer);
}

/** The picture, its first row at the top: the file has it at the bottom. Where there is no number nothing is drawn. */
export function lit(
  { width, height, values }: { width: number; height: number; values: Float32Array | Float64Array },
  { low, high, curve, tint }: { low: number; high: number; curve: Curve; tint: Tint },
): Uint8ClampedArray<ArrayBuffer> {
  const colours = table(curve, tint);
  const pixels = new Uint32Array(width * height);
  const scale = (STEPS - 1) / (high - low || 1);
  for (let y = 0; y < height; y++) {
    const line = (height - 1 - y) * width;
    for (let x = 0; x < width; x++) {
      const value = values[y * width + x] as number;
      if (Number.isNaN(value)) continue;
      const step = (value - low) * scale;
      pixels[line + x] = colours[
        step <= 0 ? 0 : step >= STEPS - 1 ? STEPS - 1 : step | 0
      ] as number;
    }
  }
  return new Uint8ClampedArray(pixels.buffer);
}
