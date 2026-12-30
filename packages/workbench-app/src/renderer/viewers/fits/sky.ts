/** The place in the sky of a point of a picture that is a plane touching it (FITS, `TAN`). */
import type { Methods } from "@kinquiria/workbench-server/protocol";

export type Sky = NonNullable<Methods["fits.open"]["result"]["parts"][number]["sky"]>;

const RADIANS = Math.PI / 180;

/** Longitude and latitude in degrees. `x` and `y` count from 1, as the header does. */
export function placeAt(sky: Sky, x: number, y: number): readonly [number, number] {
  const [px = 0, py = 0] = sky.pixel;
  const [a = 0, b = 0, c = 0, d = 0] = sky.matrix;
  const [dx, dy] = [x - px, y - py];
  const axes = [(a * dx + b * dy) * RADIANS, (c * dx + d * dy) * RADIANS];
  const [east = 0, north = 0] = sky.first === 0 ? axes : axes.reverse();
  const centre = (sky.place[sky.first] ?? 0) * RADIANS;
  const height = (sky.place[1 - sky.first] ?? 0) * RADIANS;
  const down = Math.cos(height) - north * Math.sin(height);
  const longitude = centre + Math.atan2(east, down);
  const latitude = Math.atan2(Math.sin(height) + north * Math.cos(height), Math.hypot(east, down));
  return [(((longitude / RADIANS) % 360) + 360) % 360, latitude / RADIANS];
}

const two = (value: number): string => String(value).padStart(2, "0");
/** In hours or degrees, minutes and seconds, that last with some decimals. The seconds never read 60. */
function sixties(value: number, marks: readonly [string, string, string], decimals: number) {
  const ten = 10 ** decimals;
  const all = Math.round(value * 3600 * ten);
  const seconds = (all % (60 * ten)) / ten;
  const minutes = Math.floor(all / (60 * ten));
  const written = seconds.toFixed(decimals).padStart(3 + decimals, "0");
  return `${two(Math.floor(minutes / 60))}${marks[0]}${two(minutes % 60)}${marks[1]}${written}${marks[2]}`;
}

/** As each frame is written: hours and degrees for the equatorial one, degrees for the others. */
export function written(sky: Sky, [longitude, latitude]: readonly [number, number]): string {
  const sign = latitude < 0 ? "−" : "+";
  const size = Math.abs(latitude);
  if (sky.frame === "equatorial") {
    const hours = sixties(longitude / 15, ["h", "m", "s"], 2);
    return `${hours.startsWith("24") ? "00h00m00.00s" : hours} ${sign}${sixties(size, ["°", "′", "″"], 1)}`;
  }
  return `${sky.frame === "galactic" ? "l" : "λ"} ${longitude.toFixed(4)}° ${sky.frame === "galactic" ? "b" : "β"} ${sign}${size.toFixed(4)}°`;
}
