/**
 * The figures, tables and formulas of an open PDF as boxes, so the reader can select them with a click
 * (ADR-0056). A box is never invented: what no engine located is not returned. Stored structure of a
 * library reference (GROBID's TEI, or a stored `pdf-layout@1`) is read first; else the local reader runs.
 * Boxes are in the reader's own system: PDF points at scale 1, origin top-left, page 1-based.
 */
import { type LayoutBlock, lowFidelityProvider, type PdfLayout } from "@kinquiria/harness";
import {
  type BlockRegion,
  grobidTeiText,
  type PdfStructureProvider,
  type TextBlock,
} from "@kinquiria/library";
import type { Methods } from "./methods.js";
import { apart } from "./pdf-structure-thread.js";
import { keptObjects } from "./reader-objects-kept.js";

export type ReaderObject = Methods["reader.objects"]["result"]["objects"][number];
export type ReaderHeading = Methods["reader.objects"]["result"]["headings"][number];
export type ReaderObjects = Methods["reader.objects"]["result"];

const KINDS = new Set(["figure", "table", "formula"]);
const MAX_OBJECTS = 2000;
const MAX_CAPTION = 300;
const CACHE = 32;
export const FORMULAS_NOT_DETECTED = "formulas are not detected by the local reader";

const captionOf = (text: string | undefined): string | undefined => {
  const first = (text ?? "").split("\n")[0]?.replace(/\s+/g, " ").trim() ?? "";
  return first === "" ? undefined : first.slice(0, MAX_CAPTION);
};

function boxes(
  kind: ReaderObject["kind"],
  regions: readonly BlockRegion[],
  caption: string | undefined,
): ReaderObject[] {
  return regions
    .filter(
      (r) =>
        Number.isInteger(r.page) &&
        r.page >= 1 &&
        [r.x, r.y, r.width, r.height].every(Number.isFinite) &&
        r.width > 0 &&
        r.height > 0,
    )
    .map((r) => ({
      page: r.page,
      kind,
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      ...(caption === undefined ? {} : { caption }),
    }));
}

const byPosition = (a: ReaderObject, b: ReaderObject) => a.page - b.page || a.y - b.y || a.x - b.x;

/**
 * A stored `pdf-layout@1` as far as boxes need it. (The harness validates the whole format with
 * `parsePdfLayout`, which it does not export; this reads only what the boxes use, and refuses the rest.)
 */
export function parseLayout(data: Buffer): { layout: PdfLayout } | { reason: string } {
  let raw: Record<string, unknown> | null;
  try {
    raw = JSON.parse(data.toString("utf8")) as Record<string, unknown> | null;
  } catch {
    return { reason: "not valid JSON" };
  }
  if (typeof raw !== "object" || raw === null || raw.format !== "pdf-layout@1")
    return { reason: "not a pdf-layout@1" };
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const pages = list(raw.pages).map((p) => {
    const page = (typeof p === "object" && p !== null ? p : {}) as Record<string, unknown>;
    return {
      ...page,
      blocks: list(page.blocks).filter(
        (b) => typeof b === "object" && b !== null && Array.isArray((b as LayoutBlock).regions),
      ),
    };
  });
  const images = list(raw.images).filter((i) => {
    const r = (i as { region?: unknown } | null)?.region;
    return typeof r === "object" && r !== null;
  });
  return {
    layout: {
      ...raw,
      degraded: list(raw.degraded).filter((d): d is string => typeof d === "string"),
      pages,
      images,
    } as unknown as PdfLayout,
  };
}

const NAMED = /^\s*(table|fig(?:ure)?s?\.?)\s*(?:[A-Z]\.?)?\d+/i;
/** How far a caption stands from what it names, in points: a table under the head its box leaves out, a figure over its words. */
const TABLE_REACH = 40;
const FIGURE_REACH = 30;
/** Smaller than this on a side is a logo or an icon; larger than this share of the page is the page itself, scanned. */
const SMALLEST = 36;
const WHOLE_PAGE = 0.85;

interface Captioned {
  readonly text: string;
  readonly region: BlockRegion;
  readonly kind: "table" | "figure";
}

const across = (a: BlockRegion, b: BlockRegion) =>
  Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x);
const inside = (inner: BlockRegion, outer: BlockRegion) => {
  const x = inner.x + inner.width / 2;
  const y = inner.y + inner.height / 2;
  return x >= outer.x && x <= outer.x + outer.width && y >= outer.y && y <= outer.y + outer.height;
};
const around = (a: BlockRegion, b: BlockRegion): BlockRegion => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    page: a.page,
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
};

/**
 * The figure and table boxes of a layout, and its larger pictures that have no caption. Pure.
 *
 * A table with no caption near it is not one: the local engine sees tables in equations and in lines of text, and a box
 * there would stand between the person and the words. A caption over the box is taken into it, since the engine leaves
 * out the head of the table. Pictures under one caption are one figure.
 */
export function objectsOfLayout(layout: PdfLayout): ReaderObject[] {
  const out: ReaderObject[] = [];
  const figuresOn = new Map<number, BlockRegion[]>();
  for (const page of layout.pages) {
    const blocks = page.blocks as readonly LayoutBlock[];
    const captions = blocks.flatMap((block): Captioned[] => {
      const text = block.text ?? "";
      const region = block.regions[0];
      const named = NAMED.exec(text)?.[1];
      if (named === undefined || region === undefined) return [];
      if (block.kind === "figure" || block.kind === "table") return [];
      return [{ text, region, kind: /^t/i.test(named) ? "table" : "figure" }];
    });
    const figures = new Map<string, BlockRegion>();
    for (const block of blocks) {
      if (block.kind === "table")
        for (const region of block.regions) {
          const own = captionOf(block.caption);
          if (own !== undefined) {
            out.push(...boxes("table", [region], own));
            continue;
          }
          const over = captions
            .filter(
              (caption) =>
                caption.kind === "table" &&
                across(caption.region, region) &&
                caption.region.y < region.y &&
                region.y - (caption.region.y + caption.region.height) <= TABLE_REACH,
            )
            .sort((a, b) => b.region.y - a.region.y)[0];
          if (over !== undefined)
            out.push(...boxes("table", [around(over.region, region)], captionOf(over.text)));
        }
      if (block.kind !== "figure") continue;
      for (const region of block.regions) {
        // The words right under a picture name it, before those the engine gave it.
        const foot = region.y + region.height;
        const under = captions.find(
          (caption) =>
            caption.kind === "figure" &&
            across(caption.region, region) &&
            caption.region.y >= foot - 4 &&
            caption.region.y - foot <= FIGURE_REACH,
        );
        const caption = captionOf(under?.text ?? block.caption ?? block.text) ?? "";
        const before = figures.get(caption);
        figures.set(caption, before === undefined ? region : around(before, region));
      }
    }
    for (const [caption, region] of figures)
      out.push(...boxes("figure", [region], caption === "" ? undefined : caption));
    figuresOn.set(page.page, [...figures.values()]);
  }
  const sizes = new Map(layout.pages.map((page) => [page.page, page]));
  for (const { region } of layout.images) {
    const page = sizes.get(region.page);
    const whole =
      region.width * region.height >
      WHOLE_PAGE * (page?.width ?? Number.POSITIVE_INFINITY) * (page?.height ?? 1);
    if (whole || Math.min(region.width, region.height) < SMALLEST) continue;
    if (figuresOn.get(region.page)?.some((figure) => inside(region, figure))) continue;
    out.push(...boxes("image", [region], undefined));
  }
  return out.sort(byPosition).slice(0, MAX_OBJECTS);
}

/** The headings of a layout in reading order: the contents of a PDF that brings none of its own. Pure. */
export function headingsOfLayout(layout: PdfLayout): ReaderHeading[] {
  return layout.pages
    .flatMap((page) =>
      (page.blocks as readonly LayoutBlock[]).flatMap((block): ReaderHeading[] => {
        const text = (block.text ?? "").replace(/\s+/g, " ").trim();
        const y = block.regions[0]?.y;
        return block.kind !== "heading" || text === "" || y === undefined || !Number.isFinite(y)
          ? []
          : [{ page: page.page, y, text: text.slice(0, MAX_CAPTION) }];
      }),
    )
    .slice(0, MAX_OBJECTS);
}

/** The figure, table and formula boxes of extracted text blocks (a stored GROBID structure). Pure. */
export function objectsOfBlocks(blocks: readonly TextBlock[]): ReaderObject[] {
  const out: ReaderObject[] = [];
  for (const block of blocks) {
    if (!KINDS.has(block.kind)) continue;
    out.push(
      ...boxes(
        block.kind as "figure" | "table" | "formula",
        block.regions ?? [],
        block.kind === "formula" ? undefined : captionOf(block.text),
      ),
    );
  }
  return out.sort(byPosition).slice(0, MAX_OBJECTS);
}

/** Stored structure of the open PDF, when it is a library reference that has some. */
export interface StoredStructure {
  readonly kind: "tei" | "layout";
  readonly extractor: string;
  readonly bytes: Buffer;
}

export function createReaderObjects(
  options: {
    provider?: PdfStructureProvider;
    cache?: number;
    /** Where what was found is kept between sessions; without it, only while the application runs. */
    folder?: string;
  } = {},
) {
  const provider = options.provider ?? apart(lowFidelityProvider);
  const kept = options.folder === undefined ? undefined : keptObjects(options.folder);
  const limit = options.cache ?? CACHE;
  const cache = new Map<string, ReaderObjects>();
  const underWay = new Map<string, Promise<ReaderObjects>>();

  function fromStored(stored: StoredStructure): ReaderObjects | undefined {
    if (stored.kind === "tei") {
      const text = grobidTeiText.extract(stored.bytes);
      if (text instanceof Promise || "reason" in text) return undefined;
      const objects = objectsOfBlocks(text.blocks);
      return objects.length === 0
        ? undefined
        : { objects, headings: [], engine: stored.extractor, degraded: [] };
    }
    const parsed = parseLayout(stored.bytes);
    if ("reason" in parsed) return undefined;
    const objects = objectsOfLayout(parsed.layout);
    return objects.length === 0
      ? undefined
      : {
          objects,
          headings: headingsOfLayout(parsed.layout),
          engine: stored.extractor,
          degraded: [...parsed.layout.degraded, FORMULAS_NOT_DETECTED],
        };
  }

  async function run(pdf: Buffer): Promise<{ result: ReaderObjects; ok: boolean }> {
    const engine = `${provider.id}@${provider.version}`;
    const failed = (reason: string, name = engine) => ({
      result: { objects: [], headings: [], engine: name, degraded: [reason] },
      ok: false,
    });
    try {
      const answer = await provider.structure(pdf);
      if (answer.status !== "ok")
        return failed(`the local reader could not read this PDF: ${answer.detail}`);
      const parsed = parseLayout(answer.raw.bytes);
      if ("reason" in parsed)
        return failed(`the layout is unreadable: ${parsed.reason}`, answer.raw.extractor);
      return {
        result: {
          objects: objectsOfLayout(parsed.layout),
          headings: headingsOfLayout(parsed.layout),
          engine: answer.raw.extractor,
          degraded: [...parsed.layout.degraded, FORMULAS_NOT_DETECTED],
        },
        ok: true,
      };
    } catch (error) {
      return failed(
        `the local reader failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async function find(
    byteHash: string,
    load: () => Promise<Buffer>,
    stored: () => readonly StoredStructure[],
  ): Promise<ReaderObjects> {
    let result: ReaderObjects | undefined;
    try {
      for (const s of stored()) {
        result = fromStored(s);
        if (result !== undefined) break;
      }
    } catch {
      result = undefined;
    }
    result ??= await kept?.read(byteHash);
    let ok = result !== undefined;
    if (result === undefined) {
      const ran = await run(await load());
      result = ran.result;
      ok = ran.ok;
      if (ok) await kept?.write(byteHash, result);
    }
    if (ok) {
      if (cache.size >= limit) cache.delete(cache.keys().next().value as string);
      cache.set(byteHash, result);
    }
    return result;
  }

  return {
    /**
     * Kept by the PDF's byte hash, in memory and in the folder; a failure is not kept, so a later call tries again. Two
     * calls for one PDF share one reading of it.
     */
    objects(
      byteHash: string,
      load: () => Promise<Buffer>,
      stored: () => readonly StoredStructure[] = () => [],
    ): Promise<ReaderObjects> {
      const hit = cache.get(byteHash);
      if (hit !== undefined) return Promise.resolve(hit);
      let work = underWay.get(byteHash);
      if (work === undefined) {
        work = find(byteHash, load, stored).finally(() => underWay.delete(byteHash));
        underWay.set(byteHash, work);
      }
      return work;
    },
  };
}
