/** The ground a figure needs under it to be read; none when it brings its own, or is read on any. */
export type Ground = "light" | "dark";

/** What an output says it needs (`needs_background`, which JupyterLab follows and matplotlib writes when its figure is transparent). */
export const askedGround = (metadata: unknown): Ground | undefined => {
  const asked = (metadata as { needs_background?: unknown } | undefined)?.needs_background;
  return asked === "light" || asked === "dark" ? asked : undefined;
};

/**
 * What the pixels (RGBA) of a figure need: one that is mostly see-through takes the ground its ink stands out on. A figure that covers
 * its own ground needs none. Pure.
 */
export function measuredGround(pixels: ArrayLike<number>): Ground | undefined {
  let clear = 0;
  let ink = 0;
  let light = 0;
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    const alpha = (pixels[at + 3] ?? 0) / 255;
    if (alpha < 0.05) clear++;
    ink += alpha;
    light +=
      (alpha *
        (0.2126 * (pixels[at] ?? 0) +
          0.7152 * (pixels[at + 1] ?? 0) +
          0.0722 * (pixels[at + 2] ?? 0))) /
      255;
  }
  if (ink === 0 || clear < pixels.length / 4 / 4) return undefined;
  return light / ink < 0.5 ? "light" : "dark";
}
