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
import { confineToProject } from "./project-path.js";
import { type SvgPart, svgPart, xmlText, xmlValue } from "./svg-part.js";

/** What reads and writes pictures, loaded with the first one. */
const sharp = async () => (await import("sharp")).default;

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
  /** Of a picture of dots: its media type, and whether it is stored turned. */
  readonly mime: "image/png" | "image/jpeg";
  readonly turned: boolean;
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
      turned: false,
      ...(text && { text }),
    };
  }
  const read = await (await sharp())(bytes, { limitInputPixels: MAX_PICTURE_PIXELS })
    .metadata()
    .catch(() => undefined);
  // What the bytes are, whatever the name says: a drawing with the name of a picture of dots was not made safe.
  if (read === undefined || (read.format !== "png" && read.format !== "jpeg"))
    throw refusal("rejected", "The picture cannot be read.");
  if (read.width * read.height > MAX_PICTURE_PIXELS)
    throw refusal("rejected", "The picture has more than {most} million pixels.", {
      most: MAX_PICTURE_PIXELS / 1_000_000,
    });
  const orientation = read.orientation ?? 1;
  const [width, height] = orientation >= 5 ? [read.height, read.width] : [read.width, read.height];
  return {
    hash,
    bytes,
    drawing: undefined,
    width,
    height,
    kind: "raster",
    mime: read.format === "png" ? "image/png" : "image/jpeg",
    turned: orientation > 1,
  };
}

const XMLNS =
  'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"' as const;

/** What a panel looks like in the figure, to be shown: a drawing as it was made safe, dots no larger than a screen needs. */
export async function lookOf(panel: Panel): Promise<string> {
  if (panel.drawing !== undefined)
    return dataUrl(
      "image/svg+xml",
      `<svg ${XMLNS} width="${panel.width}" height="${panel.height}" viewBox="${panel.drawing.viewBox.join(" ")}">${panel.drawing.inside}</svg>`,
    );
  if (!panel.turned && Math.max(panel.width, panel.height) <= LOOK_SIDE)
    return dataUrl(panel.mime, panel.bytes);
  const small = (await sharp())(panel.bytes, { limitInputPixels: MAX_PICTURE_PIXELS })
    .rotate()
    .resize(LOOK_SIDE, LOOK_SIDE, { fit: "inside", withoutEnlargement: true });
  return dataUrl(
    panel.mime,
    await (panel.mime === "image/png" ? small.png() : small.jpeg({ quality: 88 })).toBuffer(),
  );
}

/** The dots of a panel as they are, or turned as the camera says they are seen. */
const dotsOf = async ({ bytes, mime, turned }: Panel): Promise<string> =>
  dataUrl(
    mime,
    turned
      ? await (await sharp())(bytes, { limitInputPixels: MAX_PICTURE_PIXELS })
          .rotate()
          .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
          .toBuffer()
      : bytes,
  );

const n = (value: number): string => String(Number(value.toFixed(4)));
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
  const drawn = await Promise.all(
    layout.panels.map(async ({ x, y, width, height, letter, letterY }, index) => {
      const panel = panels[index] as Panel;
      const box = `x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}"`;
      const picture =
        panel.drawing === undefined
          ? `<image ${box} preserveAspectRatio="none" xlink:href="${await dotsOf(panel)}"/>`
          : `<svg ${box} viewBox="${panel.drawing.viewBox.join(" ")}">${panel.drawing.inside}</svg>`;
      return letter === ""
        ? picture
        : `${picture}<text x="${n(x)}" y="${n(letterY + size * BASELINE)}" font-family="Arial, Helvetica, sans-serif" font-size="${n(size)}" font-weight="700" fill="#000">${xmlText(letter)}</text>`;
    }),
  );
  const [wide, high] = [n(layout.width), n(layout.height)];
  const alt = figure.alt.trim();
  return {
    layout,
    svg: `<svg ${XMLNS} width="${wide}mm" height="${high}mm" viewBox="0 0 ${wide} ${high}"${alt === "" ? "" : ` role="img" aria-label="${xmlValue(alt)}"`}>${alt === "" ? "" : `<desc>${xmlText(alt)}</desc>`}<rect width="${wide}" height="${high}" fill="#fff"/>${drawn.join("")}</svg>\n`,
  };
}
