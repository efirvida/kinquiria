/**
 * The picture of a figure of several panels (ADR-0088): the pictures of the project as panels, and the one SVG they make, which has
 * them inside. What is on screen and what is written come from the same places (`layoutFigure`) and the same safe pictures.
 */
import { readFile, stat } from "node:fs/promises";
import { contentHash } from "@kinquiria/core/content-hash";
import {
  type FigureFile,
  type FigureLayout,
  isPanelPicture,
  layoutFigure,
  mmOfPoints,
  type PanelPicture,
} from "@kinquiria/formats";
import { refusal } from "./errors.js";
import { errno } from "./file-io.js";
import { convertSvg } from "./kq-svg.js";
import { asStored, pictureHeader } from "./picture-header.js";
import { confineToProject } from "./project-path.js";
import { type SvgPart, svgPart, xmlText, xmlValue } from "./svg-part.js";

/** The most a picture may be, and all of a figure: they are in memory together, and in the SVG as text. */
const MAX_PICTURE_BYTES = 32 * 1024 * 1024;
export const MAX_FIGURE_BYTES = 96 * 1024 * 1024;
const MAX_PICTURE_PIXELS = 100_000_000;
/** A picture of dots larger than this is looked at smaller; it is written whole. */
const LOOK_SIDE = 1600;

export interface Panel extends PanelPicture {
  readonly hash: string;
  readonly bytes: Buffer;
  readonly drawing: SvgPart | undefined;
  /** Of a picture of dots: its media type, and how it is stored for the way it is seen, as EXIF numbers it (1: as it is seen). */
  readonly mime: "image/png" | "image/jpeg";
  readonly orientation: number;
}

const dataUrl = (mime: string, bytes: Buffer | string): string =>
  `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;

/** The bytes of a picture that can be a panel; refused in words when it cannot. */
export async function pictureBytes(projectDir: string, path: string): Promise<Buffer> {
  if (/\.pdf$/i.test(path))
    throw refusal("rejected", "A PDF cannot be a panel. Save it as SVG or PNG, and add that.");
  if (!isPanelPicture(path))
    throw refusal("rejected", "Only a PNG, a JPEG or an SVG can be a panel.");
  const { target } = confineToProject(projectDir, path, "visible");
  try {
    const { size } = await stat(target);
    if (size > MAX_PICTURE_BYTES)
      throw refusal("rejected", "The picture is larger than {most} MB.", {
        most: MAX_PICTURE_BYTES / 1024 / 1024,
      });
    return await readFile(target);
  } catch (error) {
    if (errno(error) === "ENOENT" || errno(error) === "EISDIR")
      throw refusal("not_found", "This picture is not in the project any more.");
    throw error;
  }
}

/** A picture of the project as a panel. `prefix`: for the names in a drawing, unique in the figure. */
export async function readPanel(projectDir: string, path: string, prefix = "p-"): Promise<Panel> {
  const bytes = await pictureBytes(projectDir, path);
  const hash = contentHash(bytes);
  if (/\.svg$/i.test(path)) {
    const drawing = svgPart(bytes, prefix);
    const [, , width, height] = drawing.viewBox;
    const { text } = drawing;
    return {
      hash,
      bytes,
      drawing,
      width,
      height,
      kind: "svg",
      mime: "image/png",
      orientation: 1,
      ...(text && { text }),
    };
  }
  // What the bytes are, whatever the name says: a drawing with the name of a picture of dots was not made safe.
  const read = pictureHeader(bytes);
  if (read === undefined) throw refusal("rejected", "The picture cannot be read.");
  if (read.width * read.height > MAX_PICTURE_PIXELS)
    throw refusal("rejected", "The picture has more than {most} million pixels.", {
      most: MAX_PICTURE_PIXELS / 1_000_000,
    });
  const { orientation } = read;
  const [width, height] = orientation >= 5 ? [read.height, read.width] : [read.width, read.height];
  return {
    hash,
    bytes,
    drawing: undefined,
    width,
    height,
    kind: "raster",
    mime: read.format === "png" ? "image/png" : "image/jpeg",
    orientation,
  };
}

const XMLNS =
  'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"' as const;

const n = (value: number): string => String(Number(value.toFixed(4)));

/**
 * Where a dot of a stored picture goes in the picture as it is seen, both one by one, for each way a camera stores it (EXIF 1 to
 * 8): the six numbers of a `matrix()`.
 */
const SEEN = [
  [1, 0, 0, 1, 0, 0],
  [-1, 0, 0, 1, 1, 0],
  [-1, 0, 0, -1, 1, 1],
  [1, 0, 0, -1, 0, 1],
  [0, 1, 1, 0, 0, 0],
  [0, 1, -1, 0, 1, 0],
  [0, -1, -1, 0, 1, 1],
  [0, -1, 1, 0, 0, 1],
] as const;

/**
 * The dots of a panel in their place, as they are seen. They are the bytes of the file, not made again: a picture that the camera
 * stored turned is turned by where it is put, and no longer says by itself that it is to be turned, so that a program which
 * obeys the camera and one which does not show the same.
 */
function dotsIn(panel: Panel, x: number, y: number, width: number, height: number): string {
  const { orientation, mime } = panel;
  if (orientation === 1)
    return `<image x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" preserveAspectRatio="none" xlink:href="${dataUrl(mime, panel.bytes)}"/>`;
  const [a, b, c, d, e, f] = SEEN[orientation - 1] ?? SEEN[0];
  // As it is stored, a picture that lies on its side is as wide as it is seen high.
  const [wide, high] = orientation >= 5 ? [panel.height, panel.width] : [panel.width, panel.height];
  const matrix = [
    (a * width) / wide,
    (b * height) / wide,
    (c * width) / high,
    (d * height) / high,
    e * width + x,
    f * height + y,
  ];
  return `<image width="${wide}" height="${high}" preserveAspectRatio="none" transform="matrix(${matrix.map((one) => String(Number(one.toFixed(8)))).join(" ")})" xlink:href="${dataUrl(mime, asStored(panel.bytes))}"/>`;
}

/** What a panel looks like in the figure, to be shown: a drawing as it was made safe, dots no larger than a screen needs. */
export async function lookOf(panel: Panel): Promise<string> {
  if (panel.drawing !== undefined)
    return dataUrl(
      "image/svg+xml",
      `<svg ${XMLNS} width="${panel.width}" height="${panel.height}" viewBox="${panel.drawing.viewBox.join(" ")}">${panel.drawing.inside}</svg>`,
    );
  const longest = Math.max(panel.width, panel.height);
  if (panel.orientation === 1 && longest <= LOOK_SIDE) return dataUrl(panel.mime, panel.bytes);
  // Made again smaller, or as it is seen, by what draws every figure: in a process of its own, which can fail alone.
  const scale = Math.min(1, LOOK_SIDE / longest);
  const [width, height] = [panel.width, panel.height].map((side) =>
    Math.max(1, Math.round(side * scale)),
  ) as [number, number];
  const made = await convertSvg(
    Buffer.from(
      `<svg ${XMLNS} width="${width}" height="${height}">${dotsIn(panel, 0, 0, width, height)}</svg>`,
      "utf8",
    ),
    { ppi: 72 },
  );
  if (!made.ok) throw refusal("rejected", "The picture cannot be read.");
  return dataUrl("image/png", made.png);
}

/** Where the line of a letter is under its top, for each unit of its size: as a page puts it with no room between lines. */
const BASELINE = 0.8465;

/** The figure as one SVG in mm, on white paper. `panels`: in the order of the figure, each read with its own prefix. */
export async function drawFigure(
  figure: FigureFile,
  panels: readonly Panel[],
): Promise<{ readonly svg: string; readonly layout: FigureLayout }> {
  let at = 0;
  // Each place takes its own: the same picture can be there twice.
  const layout = layoutFigure(figure, () => panels[at++]);
  const size = mmOfPoints(figure.letters.size);
  const drawn = layout.panels.map(({ x, y, width, height, letter, letterY }, index) => {
    const panel = panels[index] as Panel;
    const picture =
      panel.drawing === undefined
        ? dotsIn(panel, x, y, width, height)
        : `<svg x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" viewBox="${panel.drawing.viewBox.join(" ")}">${panel.drawing.inside}</svg>`;
    return letter === ""
      ? picture
      : `${picture}<text x="${n(x)}" y="${n(letterY + size * BASELINE)}" font-family="Arial, Helvetica, sans-serif" font-size="${n(size)}" font-weight="700" fill="#000">${xmlText(letter)}</text>`;
  });
  const [wide, high] = [n(layout.width), n(layout.height)];
  const alt = figure.alt.trim();
  return {
    layout,
    svg: `<svg ${XMLNS} width="${wide}mm" height="${high}mm" viewBox="0 0 ${wide} ${high}"${alt === "" ? "" : ` role="img" aria-label="${xmlValue(alt)}"`}>${alt === "" ? "" : `<desc>${xmlText(alt)}</desc>`}<rect width="${wide}" height="${high}" fill="#fff"/>${drawn.join("")}</svg>\n`,
  };
}
