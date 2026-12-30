/** The colours of the numbers, from the least to the greatest: viridis, which is read the same in print and with any eyes. */
export const RAMP = [
  "#440154",
  "#472d7b",
  "#3b528b",
  "#2c728e",
  "#21918c",
  "#28ae80",
  "#5ec962",
  "#addc30",
  "#fde725",
] as const;
/** Red, green and blue of each, from 0 to 1. */
export const RAMP_PARTS = Float32Array.from(
  RAMP.flatMap((colour) =>
    [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16) / 255),
  ),
);
