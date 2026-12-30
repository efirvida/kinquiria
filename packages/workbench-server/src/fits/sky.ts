/** Where in the sky a picture is, when its header says it in the way most pictures do: a plane that touches the sky (`TAN`). */
import { type Header, numberOf, textOf } from "./header.js";

export interface Sky {
  /** `equatorial` is said in hours and degrees; the others, in degrees. */
  readonly frame: "equatorial" | "galactic" | "ecliptic";
  /** Which axis is the longitude: 0 or 1. */
  readonly first: number;
  /** The point of the picture, from 1, and its longitude and latitude in degrees. */
  readonly pixel: readonly number[];
  readonly place: readonly number[];
  /** Degrees for each step along the row and up the column: of the first axis, then of the second. */
  readonly matrix: readonly number[];
}

const FRAMES = { RA: "equatorial", GLON: "galactic", ELON: "ecliptic" } as const;

/** Nothing when the picture is of another kind, or bent in a way that this does not follow: a wrong place is worse than none. */
export function skyOf(header: Header): Sky | undefined {
  const kinds = [1, 2].map((n) => textOf(header, `CTYPE${n}`).trim());
  const names = kinds.map((kind) => /^([A-Z]+)-+TAN$/.exec(kind)?.[1]);
  const first = names.findIndex((name) => name !== undefined && name in FRAMES);
  const other = names[1 - first];
  if (first < 0 || !["DEC", "GLAT", "ELAT"].includes(other ?? "")) return undefined;
  if (header.values.has("A_ORDER") || header.values.has("PV1_1") || header.values.has("PV2_1"))
    return undefined;
  if ([1, 2].some((n) => !["", "deg"].includes(textOf(header, `CUNIT${n}`).trim())))
    return undefined;
  const place = [1, 2].map((n) => numberOf(header, `CRVAL${n}`));
  if (numberOf(header, "LONPOLE", 180) !== 180 || Math.abs(place[1 - first] as number) >= 90)
    return undefined;
  const has = (name: string) =>
    ["1_1", "1_2", "2_1", "2_2"].some((at) => header.values.has(`${name}${at}`));
  const steps = [1, 2].map((n) => numberOf(header, `CDELT${n}`, 1));
  const [x = 1, y = 1] = steps;
  let matrix: number[];
  if (has("CD")) matrix = ["1_1", "1_2", "2_1", "2_2"].map((at) => numberOf(header, `CD${at}`));
  else if (has("PC") || !header.values.has("CROTA2"))
    matrix = [
      x * numberOf(header, "PC1_1", 1),
      x * numberOf(header, "PC1_2"),
      y * numberOf(header, "PC2_1"),
      y * numberOf(header, "PC2_2", 1),
    ];
  else {
    const turned = (numberOf(header, "CROTA2") * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turned), Math.sin(turned)];
    matrix = [x * cos, -y * sin, x * sin, y * cos];
  }
  if (Math.abs((matrix[0] ?? 0) * (matrix[3] ?? 0) - (matrix[1] ?? 0) * (matrix[2] ?? 0)) === 0)
    return undefined;
  return {
    frame: FRAMES[names[first] as keyof typeof FRAMES],
    first,
    pixel: [1, 2].map((n) => numberOf(header, `CRPIX${n}`)),
    place,
    matrix,
  };
}

/** Whether the header says where in the sky it is, in a way that this may not follow. */
export const hasPlace = (header: Header): boolean =>
  [1, 2].every((n) => /^(?:RA|DEC|[GEHS]LON|[GEHS]LAT)-/.test(textOf(header, `CTYPE${n}`).trim()));
