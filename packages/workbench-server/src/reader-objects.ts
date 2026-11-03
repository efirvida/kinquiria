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

export type ReaderObject = Methods["reader.objects"]["result"]["objects"][number];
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

/** The figure and table boxes of a layout, and its embedded images that have no caption. Pure. */
export function objectsOfLayout(layout: PdfLayout): ReaderObject[] {
  const out: ReaderObject[] = [];
  for (const page of layout.pages)
    for (const block of page.blocks as readonly LayoutBlock[]) {
      if (block.kind !== "figure" && block.kind !== "table") continue;
      out.push(...boxes(block.kind, block.regions, captionOf(block.caption ?? block.text)));
    }
  for (const image of layout.images) out.push(...boxes("image", [image.region], undefined));
  return out.sort(byPosition).slice(0, MAX_OBJECTS);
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
  options: { provider?: PdfStructureProvider; cache?: number } = {},
) {
  const provider = options.provider ?? lowFidelityProvider;
  const limit = options.cache ?? CACHE;
  const cache = new Map<string, ReaderObjects>();

  function fromStored(stored: StoredStructure): ReaderObjects | undefined {
    if (stored.kind === "tei") {
      const text = grobidTeiText.extract(stored.bytes);
      if (text instanceof Promise || "reason" in text) return undefined;
      const objects = objectsOfBlocks(text.blocks);
      return objects.length === 0
        ? undefined
        : { objects, engine: stored.extractor, degraded: [] };
    }
    const parsed = parseLayout(stored.bytes);
    if ("reason" in parsed) return undefined;
    const objects = objectsOfLayout(parsed.layout);
    return objects.length === 0
      ? undefined
      : {
          objects,
          engine: stored.extractor,
          degraded: [...parsed.layout.degraded, FORMULAS_NOT_DETECTED],
        };
  }

  async function run(pdf: Buffer): Promise<{ result: ReaderObjects; ok: boolean }> {
    const engine = `${provider.id}@${provider.version}`;
    const failed = (reason: string, name = engine) => ({
      result: { objects: [], engine: name, degraded: [reason] },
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

  return {
    /** Cached by the PDF's byte hash; a failure is not cached, so a later call tries again. */
    async objects(
      byteHash: string,
      load: () => Promise<Buffer>,
      stored: () => readonly StoredStructure[] = () => [],
    ): Promise<ReaderObjects> {
      const hit = cache.get(byteHash);
      if (hit !== undefined) return hit;
      let result: ReaderObjects | undefined;
      try {
        for (const s of stored()) {
          result = fromStored(s);
          if (result !== undefined) break;
        }
      } catch {
        result = undefined;
      }
      let ok = result !== undefined;
      if (result === undefined) {
        const ran = await run(await load());
        result = ran.result;
        ok = ran.ok;
      }
      if (ok) {
        if (cache.size >= limit) cache.delete(cache.keys().next().value as string);
        cache.set(byteHash, result);
      }
      return result;
    },
  };
}
