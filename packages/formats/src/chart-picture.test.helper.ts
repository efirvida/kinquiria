import type { Place } from "./chart-data.js";
import type { Colour } from "./chart-find.js";

/** A picture with soft edges, as a page drawn by pdf.js has: each pixel is covered in part, by 5 × 5 samples. */
export function chartPicture(width = 660, height = 440) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const paint = (
    inside: (x: number, y: number) => boolean,
    [r, g, b]: Colour,
    box: readonly number[],
  ) => {
    const [left = 0, top = 0, right = 0, bottom = 0] = box;
    for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, bottom); y++)
      for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, right); x++) {
        let part = 0;
        for (let i = 0; i < 25; i++)
          if (inside(x + ((i % 5) + 0.5) / 5, y + (Math.floor(i / 5) + 0.5) / 5)) part += 0.04;
        const at = (y * width + x) * 4;
        [r, g, b].forEach((c, k) => {
          data[at + k] = Math.round((data[at + k] ?? 0) * (1 - part) + c * part);
        });
      }
  };
  return {
    pixels: { width, height, data },
    disc: ([x, y]: Place, r: number, colour: Colour) =>
      paint((a, b) => Math.hypot(a - x, b - y) <= r, colour, [
        x - r - 1,
        y - r - 1,
        x + r + 2,
        y + r + 2,
      ]),
    ring: ([x, y]: Place, r: number, colour: Colour) => {
      const square = (a: number, b: number) => Math.max(Math.abs(a - x), Math.abs(b - y));
      paint(
        (a, b) => square(a, b) <= r - 0.8,
        [255, 255, 255],
        [x - r - 2, y - r - 2, x + r + 3, y + r + 3],
      );
      paint((a, b) => Math.abs(square(a, b) - r) <= 0.8, colour, [
        x - r - 2,
        y - r - 2,
        x + r + 3,
        y + r + 3,
      ]);
    },
    box: (left: number, top: number, right: number, bottom: number, colour: Colour) =>
      paint((a, b) => a >= left && a <= right && b >= top && b <= bottom, colour, [
        left,
        top,
        right + 1,
        bottom + 1,
      ]),
    line: (places: readonly Place[], thick: number, colour: Colour) => {
      places.slice(1).forEach((q, i) => {
        const p = places[i] ?? q;
        const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
        const inside = (a: number, b: number) => {
          const t = Math.max(
            0,
            Math.min(1, ((a - p[0]) * dx + (b - p[1]) * dy) / (dx * dx + dy * dy)),
          );
          return Math.hypot(a - p[0] - t * dx, b - p[1] - t * dy) <= thick / 2;
        };
        paint(inside, colour, [
          Math.min(p[0], q[0]) - 3,
          Math.min(p[1], q[1]) - 3,
          Math.max(p[0], q[0]) + 4,
          Math.max(p[1], q[1]) + 4,
        ]);
      });
    },
  };
}
