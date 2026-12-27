/** How the colours of a chart are compared, and which ones its series may be drawn in (ADR-0082). Pure. */
import type { Area, Colour, Pixels } from "./chart-find.js";

const linear = Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
/** A colour where equal distances look equal (Oklab). */
export function seen(red: number, green: number, blue: number): readonly [number, number, number] {
  const [r, g, b] = [linear[red] ?? 0, linear[green] ?? 0, linear[blue] ?? 0];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Colours nearer than this are the same one. The edge of a mark, mixed with the paper, stays out. */
export const SAME_COLOUR = 0.11;

/** Below this every colour is black ink: how black it is says how it was printed or scanned, and not what it is. */
const BLACK = 32;
/** A colour as it is compared: `seen`, with all the blacks as one. */
export const inked = (red: number, green: number, blue: number) =>
  seen(Math.max(BLACK, red), Math.max(BLACK, green), Math.max(BLACK, blue));

/** Whether a colour is the same as this one, to the eye. */
export function likeColour(colour: Colour, near = SAME_COLOUR): (other: Colour) => boolean {
  const [l, a, b] = inked(...colour);
  return (other) => {
    const [m, c, d] = inked(...other);
    return Math.hypot(m - l, c - a, d - b) <= near;
  };
}

/** How many colours of a picture are counted as one: the grain of a scan gives each place its own. */
const SHADES = 12;
/** How far a colour is from the mix of another with the paper, and is still taken for a soft edge. */
const MIXED = 24;
/** How many places of a picture are looked at for its colours. */
const LOOKED = 500_000;
/** The part of the places of a light colour that are inside it, when it is a series and not the soft edge of another. */
const WHOLE = 0.4;

interface Shade {
  readonly colour: Colour;
  /** How many places have it, and how many of these are inside it. */
  readonly all: number;
  readonly solid: number;
}

/** The colours of a part of a picture, most used first. */
function shadesOf(pixels: Pixels, area: Area): Shade[] {
  const [left, top] = [Math.max(0, Math.round(area.left)), Math.max(0, Math.round(area.top))];
  const [right, bottom] = [
    Math.min(pixels.width, area.right),
    Math.min(pixels.height, area.bottom),
  ];
  // A large picture is looked at in some of its places: what is used most is seen in them too.
  const every = Math.max(1, Math.round(Math.sqrt(((right - left) * (bottom - top)) / LOOKED)));
  const shadeAt = (x: number, y: number) => {
    const i = (y * pixels.width + x) * 4;
    const [r = 0, g = 0, b = 0] = [pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]];
    return (Math.round(r / SHADES) << 16) | (Math.round(g / SHADES) << 8) | Math.round(b / SHADES);
  };
  const counts = new Map<
    number,
    { all: number; solid: number; sum: [number, number, number]; exact: Map<number, number> }
  >();
  for (let y = top; y < bottom; y += every)
    for (let x = left; x < right; x += every) {
      const key = shadeAt(x, y);
      const count = counts.get(key) ?? { all: 0, solid: 0, sum: [0, 0, 0], exact: new Map() };
      const i = (y * pixels.width + x) * 4;
      const [r = 0, g = 0, b = 0] = [pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]];
      const own = (r << 16) | (g << 8) | b;
      count.all++;
      count.sum[0] += r;
      count.sum[1] += g;
      count.sum[2] += b;
      count.exact.set(own, (count.exact.get(own) ?? 0) + 1);
      if (x > left && y > top && shadeAt(x - 1, y) === key && shadeAt(x, y - 1) === key)
        count.solid++;
      counts.set(key, count);
    }
  /** The colour itself where most have it, as in a drawing; what they are together in a scan. */
  const colourOf = ({ all, sum, exact }: NonNullable<ReturnType<typeof counts.get>>): Colour => {
    const [own, times] = [...exact].reduce((a, b) => (b[1] > a[1] ? b : a));
    return times * 2 > all
      ? [own >> 16, (own >> 8) & 255, own & 255]
      : [Math.round(sum[0] / all), Math.round(sum[1] / all), Math.round(sum[2] / all)];
  };
  return [...counts.values()]
    .filter(({ all }) => all >= 6)
    .sort((a, b) => b.all - a.all)
    .map((count) => ({ all: count.all, solid: count.solid, colour: colourOf(count) }));
}

const WHITE: Colour = [255, 255, 255];
const paperIn = (shades: readonly Shade[]): Colour =>
  shades.find(({ colour }) => Math.min(...colour) > 200)?.colour ?? WHITE;
/** The colour of the paper, which in a scan is not white. */
export const paperOf = (pixels: Pixels, area: Area): Colour => paperIn(shadesOf(pixels, area));

/** The colours that are not of the paper nor of the ink, most used first: what a series may be drawn in. */
export function mainColours(pixels: Pixels, area: Area, most = 6): Colour[] {
  const found = shadesOf(pixels, area);
  const paper = paperIn(found);
  const [light, warm, cold] = seen(...paper);
  const chosen: { colour: Colour; look: readonly [number, number, number] }[] = [];
  const same = (a: readonly number[], b: readonly number[]) =>
    Math.hypot(...a.map((value, i) => value - (b[i] ?? 0))) < SAME_COLOUR;
  for (const { colour, all, solid } of found) {
    const whole = solid >= 12 && solid > all * WHOLE;
    const look = seen(...colour);
    // The ink has no colour of its own, and neither has the paper.
    if (Math.min(Math.hypot(look[1], look[2]), Math.hypot(look[1] - warm, look[2] - cold)) < 0.04)
      continue;
    if (same(look, [light, warm, cold]) && !whole) continue;
    if (chosen.some((one) => same(one.look, look))) continue;
    // The soft edge of a mark is its colour mixed with the paper. A light series is not: it has whole places of one colour.
    const edge = chosen.some((one) => {
      const away = (of: Colour) => paper.reduce((sum, value, i) => sum + value - (of[i] ?? 0), 0);
      const part = away(colour) / Math.max(1, away(one.colour));
      const mixed = one.colour.map(
        (c, i) => (paper[i] ?? 255) * (1 - part) + c * part - (colour[i] ?? 0),
      );
      return part < 1 && Math.hypot(...mixed) < MIXED;
    });
    if (edge && !whole) continue;
    chosen.push({ colour, look });
    if (chosen.length === most) break;
  }
  return chosen.map((one) => one.colour);
}
