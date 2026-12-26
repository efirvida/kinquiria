/**
 * `pdf-layout@1`: the stored raw output of the low-fidelity layout reader, and the text extractor that
 * reads it. The JSON holds, per page, the blocks the reader's router chose (paragraph, heading, table,
 * figure, caption), each with its source engine and confidence, its section path and its regions in the
 * `BlockRegion` system, plus the tables' cell texts and the members and versions used.
 *
 * The extractor only reads that JSON. It imports no PDF engine, so a text made from this asset can be
 * reproduced on a machine where an engine (a native addon) is missing.
 */

import {
  ASSET_MEDIA_TYPE,
  type BlockRegion,
  registerTextExtractor,
  type TextBlock,
  type TextExtractor,
} from "@kinquiria/library";

export const PDF_LAYOUT_FORMAT = "pdf-layout@1";
export const PDF_LAYOUT_EXTRACTOR_ID = "pdf-layout-json@1";

export type LayoutConfidence = "high" | "low";

/** A layout block of the member that supplied the regions, aligned to this block. */
export interface LayoutAnnotation {
  readonly source: string;
  readonly kind: string;
  readonly regions: readonly BlockRegion[];
}

export interface LayoutBlock {
  /** paragraph, heading, table, figure or caption. */
  readonly kind: string;
  /** Enclosing section titles joined by ` > `. */
  readonly section: string;
  /** The block's text; a table has none: its text is `caption` and `cells`. */
  readonly text?: string;
  /** A table's caption text, possibly empty. */
  readonly caption?: string;
  /** A table's rows of cell texts. */
  readonly cells?: readonly (readonly string[])[];
  /** The engine that produced this element. */
  readonly source: string;
  readonly confidence: LayoutConfidence;
  /** Where the block lies on the page: a table's or figure's own boxes, else the text's. */
  readonly regions: readonly BlockRegion[];
  readonly layout?: LayoutAnnotation;
}

export interface LayoutPage {
  readonly page: number;
  readonly width?: number;
  readonly height?: number;
  readonly blocks: readonly LayoutBlock[];
}

/** An embedded image with no `Fig. N` caption within reach: kept, but not a figure. */
export interface LayoutImage {
  readonly page: number;
  readonly region: BlockRegion;
  readonly source: string;
  readonly confidence: "low";
}

export interface PdfLayout {
  readonly format: typeof PDF_LAYOUT_FORMAT;
  /** The reader and its rules, for example `lowfi-reader@1`. */
  readonly reader: string;
  /** Version of each member engine, `null` when it was not available for this document. */
  readonly members: Readonly<Record<string, string | null>>;
  /** Purposes a missing or failed member left unserved for this document. */
  readonly degraded: readonly string[];
  /** Purposes the reader does not serve at all. */
  readonly notServed: readonly string[];
  readonly pages: readonly LayoutPage[];
  readonly images: readonly LayoutImage[];
  /** Where lines and shapes are drawn, near ones together: a chart that is not a picture. Absent when there are none. */
  readonly drawings?: readonly BlockRegion[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function regionOf(raw: unknown): BlockRegion | undefined {
  if (!isObject(raw)) return undefined;
  const { page, x, y, width, height } = raw;
  if (!Number.isInteger(page) || (page as number) < 1) return undefined;
  if (!finite(x) || !finite(y) || !finite(width) || !finite(height)) return undefined;
  if (width < 0 || height < 0) return undefined;
  return { page: page as number, x, y, width, height };
}

/** The text of a table block: its caption, then its rows with tabs between cells, as `grobid-tei@1` does. */
export function tableText(caption: string, cells: readonly (readonly string[])[]): string {
  return [caption, ...cells.map((row) => row.join("\t"))].filter((part) => part !== "").join("\n");
}

/** One stored block as a text block's pieces, or why the JSON is not a layout. */
function readBlock(raw: unknown, where: string): { block: LayoutBlock } | { reason: string } {
  if (!isObject(raw)) return { reason: `${where} is not an object` };
  const { kind, section, text, caption, cells, source, confidence, regions } = raw;
  if (typeof kind !== "string" || kind === "") return { reason: `${where}.kind is missing` };
  if (typeof section !== "string") return { reason: `${where}.section is missing` };
  if (typeof source !== "string" || source === "") return { reason: `${where}.source is missing` };
  if (confidence !== "high" && confidence !== "low")
    return { reason: `${where}.confidence is neither high nor low` };
  if (!Array.isArray(regions)) return { reason: `${where}.regions is not a list` };
  const parsed: BlockRegion[] = [];
  for (const r of regions) {
    const region = regionOf(r);
    if (region === undefined) return { reason: `${where} has a malformed region` };
    parsed.push(region);
  }
  let layout: LayoutAnnotation | undefined;
  if (raw.layout !== undefined) {
    const a = raw.layout;
    const regs = isObject(a) && Array.isArray(a.regions) ? a.regions.map(regionOf) : [];
    if (
      !isObject(a) ||
      typeof a.source !== "string" ||
      typeof a.kind !== "string" ||
      regs.some((r) => r === undefined)
    )
      return { reason: `${where}.layout is malformed` };
    layout = { source: a.source, kind: a.kind, regions: regs as BlockRegion[] };
  }
  const base = {
    kind,
    section,
    source,
    confidence: confidence as LayoutConfidence,
    regions: parsed,
    ...(layout ? { layout } : {}),
  };
  if (kind === "table") {
    if (typeof caption !== "string") return { reason: `${where}.caption is missing` };
    if (
      !Array.isArray(cells) ||
      !cells.every((row) => Array.isArray(row) && row.every((c) => typeof c === "string"))
    )
      return { reason: `${where}.cells is not a list of rows of strings` };
    return { block: { ...base, caption, cells: cells as string[][] } };
  }
  if (typeof text !== "string") return { reason: `${where}.text is missing` };
  return { block: { ...base, text } };
}

/** Parse and check the stored JSON; the reason names the first thing wrong. */
export function parsePdfLayout(data: Buffer): { layout: PdfLayout } | { reason: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(data.toString("utf8"));
  } catch (error) {
    return { reason: `the layout is not valid JSON: ${(error as Error).message}` };
  }
  if (!isObject(raw)) return { reason: "the layout is not a JSON object" };
  if (raw.format !== PDF_LAYOUT_FORMAT)
    return { reason: `unsupported layout format ${JSON.stringify(raw.format)}` };
  if (typeof raw.reader !== "string") return { reason: "the layout names no reader" };
  const { members, degraded, notServed, pages, images, drawings } = raw;
  if (!isObject(members)) return { reason: "the layout lists no members" };
  const strings = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((s) => typeof s === "string");
  if (!strings(degraded) || !strings(notServed))
    return { reason: "degraded or notServed is malformed" };
  if (!Array.isArray(pages)) return { reason: "the layout has no pages" };
  const outPages: LayoutPage[] = [];
  for (const [i, page] of pages.entries()) {
    if (!isObject(page) || !Number.isInteger(page.page) || (page.page as number) < 1)
      return { reason: `pages[${i}] has no page number` };
    if (!Array.isArray(page.blocks)) return { reason: `pages[${i}].blocks is not a list` };
    const blocks: LayoutBlock[] = [];
    for (const [j, b] of page.blocks.entries()) {
      const read = readBlock(b, `pages[${i}].blocks[${j}]`);
      if ("reason" in read) return read;
      blocks.push(read.block);
    }
    outPages.push({
      page: page.page as number,
      ...(finite(page.width) ? { width: page.width } : {}),
      ...(finite(page.height) ? { height: page.height } : {}),
      blocks,
    });
  }
  const outImages: LayoutImage[] = [];
  for (const im of Array.isArray(images) ? images : []) {
    const region = isObject(im) ? regionOf(im.region) : undefined;
    if (region === undefined || !isObject(im) || typeof im.source !== "string")
      return { reason: "the layout has a malformed image entry" };
    outImages.push({ page: region.page, region, source: im.source, confidence: "low" });
  }
  const outDrawings = (Array.isArray(drawings) ? drawings : []).map(regionOf);
  if (outDrawings.includes(undefined)) return { reason: "the layout has a malformed drawing" };
  return {
    layout: {
      format: PDF_LAYOUT_FORMAT,
      reader: raw.reader,
      members: members as Record<string, string | null>,
      degraded,
      notServed,
      pages: outPages,
      images: outImages,
      ...(outDrawings.length === 0 ? {} : { drawings: outDrawings as BlockRegion[] }),
    },
  };
}

/** The stored JSON for a layout: fixed key order and no clock, so the same input gives the same bytes. */
export function serializePdfLayout(layout: PdfLayout): Buffer {
  return Buffer.from(`${JSON.stringify(layout)}\n`, "utf8");
}

const SEPARATOR = "\n\n";

/** `pdf-layout-json@1`: the blocks of a stored `pdf-layout@1`, in page order, with offsets into one text. */
export const pdfLayoutExtractor: TextExtractor = {
  id: PDF_LAYOUT_EXTRACTOR_ID,
  extract(data) {
    const parsed = parsePdfLayout(data);
    if ("reason" in parsed) return parsed;
    return textOfPages(parsed.layout.pages, "the layout holds no text");
  },
};

/** The blocks of stored pages, with their offsets into one text; `reason` when there are none. */
export function textOfPages(
  pages: readonly LayoutPage[],
  reason: string,
): { text: string; blocks: readonly TextBlock[] } | { reason: string } {
  const blocks: TextBlock[] = [];
  let text = "";
  for (const page of pages) {
    for (const b of page.blocks) {
      const own =
        b.kind === "table" ? tableText(b.caption ?? "", b.cells ?? []) : (b.text ?? "").trim();
      if (own === "") continue;
      if (text !== "") text += SEPARATOR;
      const start = text.length;
      text += own;
      blocks.push({
        kind: b.kind,
        section: b.section,
        text: own,
        start,
        end: text.length,
        pages: [page.page],
        ...(b.regions.length > 0 ? { regions: b.regions } : {}),
      });
    }
  }
  return blocks.length === 0 ? { reason } : { text, blocks };
}

/** Register `pdf-layout-json@1` for its media type, so stored layouts can be read. Returns the undo. */
export function registerPdfLayoutExtractor(): () => void {
  return registerTextExtractor(ASSET_MEDIA_TYPE.pdfLayout, pdfLayoutExtractor);
}
