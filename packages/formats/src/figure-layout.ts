/**
 * Where each panel of a figure goes and what can be measured of it (ADR-0088). One set of sums for what is on screen and for the
 * picture that is written, so that both are the same. Everything is in mm, except letters, which are in points.
 */
import { type FigureFile, letterOf } from "./figure-file.js";

/** Points and mm of one inch. */
const INCH = { points: 72, mm: 25.4 } as const;
export const mmOfPoints = (points: number): number => (points / INCH.points) * INCH.mm;

/** What is known of a picture: its size in its own units (pixels, or the units of its drawing). */
export interface PanelPicture {
  readonly width: number;
  readonly height: number;
  readonly kind: "raster" | "svg";
  /** The smallest and the largest letter of a drawing, in its units; absent when it has no text that can be read. */
  readonly text?: { readonly smallest: number; readonly largest: number } | undefined;
}

export interface PlacedPanel {
  readonly path: string;
  readonly letter: string;
  /** Its name in words also when the figure prints no letters. */
  readonly name: string;
  readonly row: number;
  readonly place: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The top of its letter. */
  readonly letterY: number;
}
export interface FigureLayout {
  readonly width: number;
  readonly height: number;
  readonly panels: readonly PlacedPanel[];
}

/** The shape of a picture that cannot be read: what is left for it. */
const NO_PICTURE = { width: 4, height: 3 } as const;
/** The room of a letter, for each point of its size. */
const LETTER_ROOM = 1.35;

/** Each row is as wide as the figure and as high as its tallest panel; the pictures of a row begin at the same height. */
export function layoutFigure(
  figure: FigureFile,
  pictureOf: (path: string) => PanelPicture | undefined,
): FigureLayout {
  const { gap, width, letters } = figure;
  const strip = letters.style === "none" ? 0 : mmOfPoints(letters.size * LETTER_ROOM);
  const panels: PlacedPanel[] = [];
  let y = 0;
  for (const [row, { panels: own }] of figure.rows.entries()) {
    if (row > 0) y += gap;
    const room = Math.max(width - gap * (own.length - 1), width * 0.1);
    const all = own.reduce((sum, { share }) => sum + share, 0);
    let x = 0;
    let tallest = 0;
    for (const [place, { path, share }] of own.entries()) {
      const shape = pictureOf(path) ?? NO_PICTURE;
      const wide = (room * share) / all;
      const high = (wide * shape.height) / shape.width;
      const at = panels.length;
      panels.push({
        path,
        letter: letterOf(at, letters.style),
        name: letterOf(at, letters.style === "A" ? "A" : "a"),
        row,
        place,
        x,
        y: y + strip,
        width: wide,
        height: high,
        letterY: y,
      });
      x += wide + gap;
      tallest = Math.max(tallest, high);
    }
    y += strip + tallest;
  }
  return { width, height: y, panels };
}

export interface MeasuredPanel {
  /** Its letter. */
  readonly name: string;
  readonly kind: PanelPicture["kind"];
  /** The dots per inch it is printed with; only of a picture of dots. */
  readonly dpi?: number;
  /** The smallest and the largest letter in it, in points as printed; only of a drawing whose text can be read. */
  readonly text?: { readonly smallest: number; readonly largest: number };
}

/** What can be measured of each panel as it is printed. A panel whose picture is not known is not there. */
export function measureFigure(
  layout: FigureLayout,
  pictureOf: (path: string) => PanelPicture | undefined,
): MeasuredPanel[] {
  return layout.panels.flatMap(({ path, name, width }): MeasuredPanel[] => {
    const picture = pictureOf(path);
    if (picture === undefined) return [];
    if (picture.kind === "raster")
      return [{ name, kind: "raster", dpi: picture.width / (width / INCH.mm) }];
    const points = (units: number) => (((units * width) / picture.width) * INCH.points) / INCH.mm;
    return [
      {
        name,
        kind: "svg",
        ...(picture.text && {
          text: {
            smallest: points(picture.text.smallest),
            largest: points(picture.text.largest),
          },
        }),
      },
    ];
  });
}

/** The size of the picture of dots, at a resolution. */
export const pixelsOf = ({ width, height }: FigureLayout, dpi: number): [number, number] => [
  Math.max(1, Math.round((width / INCH.mm) * dpi)),
  Math.max(1, Math.round((height / INCH.mm) * dpi)),
];
