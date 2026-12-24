/**
 * The bundled low-fidelity layout reader (ADR-0032 decision 6) as a `PdfStructureProvider`: a per-purpose
 * router over `pdfjs-dist` (text, headings, embedded images) and `@llamaindex/liteparse` (tables and layout
 * blocks), with one filter, caption proximity, deciding which images are figures. The rules are data
 * (`lowfi-rules.ts`); the measured logic is ported from `experiments/pdf-eval` (`align.mjs`,
 * `adapters/ensemble.mjs`).
 *
 * The raw output is `pdf-layout@1` (`lowfi-layout.ts`), stored as an asset derived from the PDF and read by
 * `pdf-layout-json@1`, which runs no engine. `liteparse` is an optional dependency with a native addon:
 * when it cannot load, or fails on a document, the answer is the `pdfjs` part with the purposes it left
 * unserved in `degraded`.
 */

import { createRequire } from "node:module";
import {
  ASSET_MEDIA_TYPE,
  type BlockRegion,
  type PdfEngineAvailability,
  type PdfHeaderResult,
  type PdfReferencesResult,
  type PdfStructureProvider,
  type PdfStructureResult,
  type TextBlock,
} from "@kinquiria/library";
import {
  type LayoutAnnotation,
  type LayoutBlock,
  type LayoutConfidence,
  type LayoutImage,
  type LayoutPage,
  PDF_LAYOUT_FORMAT,
  type PdfLayout,
  serializePdfLayout,
} from "./lowfi-layout.js";
import { LOWFI_RULES, type LowFiRules } from "./lowfi-rules.js";
import { PDF_LIMITS } from "./pdf.js";
import { pdfjsTextExtractor } from "./pdfjs-text.js";

// ---- members ---------------------------------------------------------------------------------

/** One layout block of liteparse, in the 72-dpi, top-left, CropBox space of its page. */
export interface LiteBlock {
  readonly kind: string;
  readonly text?: string;
  readonly header?: readonly { readonly text: string }[];
  readonly rows?: readonly (readonly { readonly text: string }[])[];
  readonly bbox?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface LiteResult {
  readonly pages: readonly { readonly pageNum: number; readonly blocks?: readonly LiteBlock[] }[];
}

/** A loaded liteparse: its version and one call that reads a PDF. */
export interface LiteMember {
  readonly version: string;
  parse(pdf: Buffer): Promise<LiteResult>;
}

/** Loads liteparse, or answers `undefined` when the package or its native addon is not there. */
export type LiteLoader = () => Promise<LiteMember | undefined>;

export interface LowfiOptions {
  /** Replaces the liteparse member (tests, or another build of it). */
  readonly liteparse?: LiteLoader;
  /** Replaces the packaged rules. */
  readonly rules?: LowFiRules;
}

/** OCR off, blocks on. Nothing is downloaded or sent anywhere: liteparse is a local library. */
export const loadLiteparse: LiteLoader = async () => {
  try {
    const lib = await import("@llamaindex/liteparse");
    const version = (
      createRequire(import.meta.url)("@llamaindex/liteparse/package.json") as { version: string }
    ).version;
    return {
      version,
      async parse(pdf) {
        const parser = new lib.LiteParse({
          ocrEnabled: false,
          extractBlocks: true,
          outputFormat: "json",
          quiet: true,
        });
        try {
          return (await parser.parse(pdf)) as unknown as LiteResult;
        } finally {
          (parser as unknown as { close?: () => void }).close?.();
        }
      },
    };
  } catch {
    return undefined;
  }
};

interface PdfjsImages {
  readonly version: string;
  readonly pages: readonly {
    readonly page: number;
    readonly width: number;
    readonly height: number;
    readonly images: readonly BlockRegion[];
    readonly drawings?: readonly BlockRegion[];
  }[];
}

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjs: Promise<PdfjsModule> | undefined;
function loadPdfjs(): Promise<PdfjsModule> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjs;
}

/** Matrix product `a · b` of two PDF 2×3 affine matrices. */
function multiply(a: readonly number[], b: readonly number[]): number[] {
  const [a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0] = a;
  const [b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0] = b;
  return [
    a0 * b0 + a2 * b1,
    a1 * b0 + a3 * b1,
    a0 * b2 + a2 * b3,
    a1 * b2 + a3 * b3,
    a0 * b4 + a2 * b5 + a4,
    a1 * b4 + a3 * b5 + a5,
  ];
}

/** Boxes of the images each page paints, in the displayed page (CropBox origin at the top-left). */
async function readImages(pdf: Buffer): Promise<PdfjsImages> {
  const lib = await loadPdfjs();
  const { OPS } = lib;
  const imageOps = new Set<number>([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
    OPS.paintImageXObjectRepeat,
  ]);
  const task = lib.getDocument({
    data: new Uint8Array(pdf),
    verbosity: 0,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: false,
  });
  const timer = setTimeout(() => void task.destroy().catch(() => {}), PDF_LIMITS.timeoutMs * 6);
  try {
    const doc = await task.promise;
    const pages: PdfjsImages["pages"][number][] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const list = await page.getOperatorList();
      const images: BlockRegion[] = [];
      const drawn: BlockRegion[] = [];
      let ctm = [1, 0, 0, 1, 0, 0];
      const stack: number[][] = [];
      list.fnArray.forEach((fn, i) => {
        const args = list.argsArray[i] as unknown;
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
        else if (fn === OPS.transform && Array.isArray(args)) ctm = multiply(ctm, args as number[]);
        else if (fn === OPS.paintFormXObjectBegin && Array.isArray(args)) {
          stack.push(ctm);
          if (Array.isArray(args[0])) ctm = multiply(ctm, args[0] as number[]);
        } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
        else if (imageOps.has(fn)) {
          const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = multiply(viewport.transform, ctm);
          const xs = [e, a + e, c + e, a + c + e];
          const ys = [f, b + f, d + f, b + d + f];
          const x = Math.min(...xs);
          const y = Math.min(...ys);
          images.push({
            page: number,
            x,
            y,
            width: Math.max(...xs) - x,
            height: Math.max(...ys) - y,
          });
        } else if (fn === OPS.constructPath && Array.isArray(args)) {
          // What is painted with the path, its data, and its box; a path that only clips draws nothing.
          const box = args[2] as ArrayLike<number> | null | undefined;
          if (args[0] === OPS.endPath || !box || drawn.length >= MOST_PATHS) return;
          const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = multiply(viewport.transform, ctm);
          const corners = [0, 2].flatMap((i) =>
            [1, 3].map((j) => [box[i] ?? Number.NaN, box[j] ?? Number.NaN] as const),
          );
          const xs = corners.map(([x, y]) => a * x + c * y + e);
          const ys = corners.map(([x, y]) => b * x + d * y + f);
          const [left, top] = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys))];
          const width = Math.min(viewport.width, Math.max(...xs)) - left;
          const height = Math.min(viewport.height, Math.max(...ys)) - top;
          if (width >= 0 && height >= 0)
            drawn.push({ page: number, x: left, y: top, width, height });
        }
      });
      pages.push({
        page: number,
        width: viewport.width,
        height: viewport.height,
        images,
        drawings: drawnParts(drawn, viewport),
      });
      page.cleanup();
    }
    return { version: lib.version, pages };
  } finally {
    clearTimeout(timer);
    await task.destroy().catch(() => {});
  }
}

/** A page of a map or of a mesh can have a million of them; its box is known long before. */
const MOST_PATHS = 20_000;
/** Lines nearer than this, in points, are of one drawing. */
const TOGETHER = 12;
/** A drawing is larger than this on both sides; a rule, a fraction or a frame of an equation is not one. */
const LEAST_DRAWING = 36;

/** The boxes of the drawings of a page: paths that touch or almost touch, joined. Pure. */
export function drawnParts(
  paths: readonly BlockRegion[],
  page: { readonly width: number; readonly height: number },
): BlockRegion[] {
  // The page coloured whole, or its frame, is not a drawing, and would join all that is on it.
  const parts = paths.filter((p) => p.width < page.width * 0.95 || p.height < page.height * 0.95);
  const joined: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const path of parts) {
    let own = {
      left: path.x,
      top: path.y,
      right: path.x + path.width,
      bottom: path.y + path.height,
    };
    // Each that it reaches is taken into it, until it reaches no other.
    for (let i = 0; i < joined.length; ) {
      const other = joined[i];
      if (
        other === undefined ||
        other.left - own.right > TOGETHER ||
        own.left - other.right > TOGETHER ||
        other.top - own.bottom > TOGETHER ||
        own.top - other.bottom > TOGETHER
      ) {
        i++;
        continue;
      }
      own = {
        left: Math.min(own.left, other.left),
        top: Math.min(own.top, other.top),
        right: Math.max(own.right, other.right),
        bottom: Math.max(own.bottom, other.bottom),
      };
      joined.splice(i, 1);
      i = 0;
    }
    joined.push(own);
  }
  const number = paths[0]?.page ?? 1;
  return joined
    .filter((p) => p.right - p.left >= LEAST_DRAWING && p.bottom - p.top >= LEAST_DRAWING)
    .map((p) => ({
      page: number,
      x: p.left,
      y: p.top,
      width: p.right - p.left,
      height: p.bottom - p.top,
    }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

// ---- geometry (ported from experiments/pdf-eval/align.mjs) ------------------------------------

const round = (n: number) => Math.round(n * 100) / 100;
const roundRegion = (r: BlockRegion): BlockRegion => ({
  page: r.page,
  x: round(r.x),
  y: round(r.y),
  width: round(r.width),
  height: round(r.height),
});

function iou(a: BlockRegion, b: BlockRegion): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function centreInside(inner: BlockRegion, outer: BlockRegion): boolean {
  const cx = inner.x + inner.width / 2;
  const cy = inner.y + inner.height / 2;
  return (
    cx >= outer.x && cx <= outer.x + outer.width && cy >= outer.y && cy <= outer.y + outer.height
  );
}

const CAPTION = /^\s*(table|fig(?:ure)?s?\.?)\s*((?:[A-Z]\.)?\d+)/i;

interface Caption {
  readonly kind: "table" | "figure";
  readonly number: string;
  readonly block: number;
  readonly page: number;
  readonly region: BlockRegion;
}

interface Linked {
  readonly number: string;
  readonly block: number;
}

const gapY = (a: BlockRegion, b: BlockRegion) =>
  Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height));
const overlapX = (a: BlockRegion, b: BlockRegion) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0;

/** The nearest caption of `kind` on the element's page that overlaps it horizontally and lies within `maxGap` points. */
function linkCaption(
  element: BlockRegion,
  captions: readonly Caption[],
  kind: Caption["kind"],
  maxGap: number,
): Linked | undefined {
  let best: { gap: number; caption: Caption } | undefined;
  for (const caption of captions) {
    if (
      caption.kind !== kind ||
      caption.page !== element.page ||
      !overlapX(caption.region, element)
    )
      continue;
    const gap = gapY(caption.region, element);
    if (gap <= maxGap && (best === undefined || gap < best.gap)) best = { gap, caption };
  }
  return best && { number: best.caption.number, block: best.caption.block };
}

const median = (values: readonly number[]): number | undefined => {
  if (values.length === 0) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
};

// ---- the router -------------------------------------------------------------------------------

interface PdfBlock {
  readonly kind: string;
  readonly section: string;
  readonly text: string;
  readonly page: number;
  readonly region: BlockRegion | undefined;
}

export interface RouterInput {
  readonly pdfjs: { readonly version: string; readonly blocks: readonly TextBlock[] };
  /** Page sizes and embedded images; `undefined` when pdf.js could not list them. */
  readonly images: PdfjsImages | undefined;
  /** liteparse's result; `undefined` when the member is missing or failed. */
  readonly liteparse: { readonly version: string; readonly result: LiteResult } | undefined;
}

interface Table {
  readonly page: number;
  readonly region: BlockRegion | undefined;
  readonly cells: readonly (readonly string[])[];
}

interface Candidate {
  readonly source: string;
  /** Every source that saw this picture (the first is `source`). */
  readonly seenBy: Set<string>;
  readonly region: BlockRegion;
}

function liteTables(result: LiteResult, rules: LowFiRules): Table[] {
  const tables: Table[] = [];
  for (const pg of result.pages) {
    for (const b of pg.blocks ?? []) {
      if (b.kind !== "table") continue;
      const rows = [...(b.header?.length ? [b.header] : []), ...(b.rows ?? [])];
      const cells = rows.map((row) => row.map((c) => c.text.trim()));
      const region = b.bbox && { page: pg.pageNum, ...b.bbox };
      const twin = region
        ? tables.find(
            (t) =>
              t.page === pg.pageNum && t.region && iou(t.region, region) >= rules.tables.dedupIou,
          )
        : undefined;
      if (!twin) tables.push({ page: pg.pageNum, region, cells });
    }
  }
  return tables;
}

/** The router: pure, no engine. Text from pdf.js, tables and layout blocks from liteparse, figures by caption. */
export function routeLayout(input: RouterInput, rules: LowFiRules = LOWFI_RULES): PdfLayout {
  const blocks: PdfBlock[] = input.pdfjs.blocks.map((b) => ({
    kind: b.kind,
    section: b.section,
    text: b.text,
    page: b.pages?.[0] ?? 1,
    region: b.regions?.[0],
  }));
  const captions: Caption[] = [];
  blocks.forEach((b, block) => {
    const m = CAPTION.exec(b.text);
    if (m && b.region)
      captions.push({
        kind: /^table/i.test(m[1] ?? "") ? "table" : "figure",
        number: (m[2] ?? "").toUpperCase(),
        block,
        page: b.page,
        region: b.region,
      });
  });
  const lineHeight =
    median(blocks.flatMap((b) => (b.region && b.region.height < 20 ? [b.region.height] : []))) ??
    10;
  const maxGap = rules.captionLines * lineHeight;

  // Layout blocks of the region source, each aligned to the text block it falls on.
  const annotation = new Map<number, LayoutAnnotation>();
  if (input.liteparse) {
    const aligned = new Map<number, { kind: string; regions: BlockRegion[]; best: number }>();
    for (const pg of input.liteparse.result.pages) {
      for (const lb of pg.blocks ?? []) {
        if (lb.kind === "table" || lb.kind === "figure" || lb.kind === "rule" || !lb.bbox) continue;
        const region = { page: pg.pageNum, ...lb.bbox };
        let best: { index: number; score: number; area: number } | undefined;
        blocks.forEach((b, index) => {
          if (b.page !== pg.pageNum || !b.region) return;
          const score = iou(region, b.region);
          const hit =
            score >= rules.regions.iou ||
            (rules.regions.centreInside && centreInside(region, b.region));
          if (!hit) return;
          const area = b.region.width * b.region.height;
          if (!best || score > best.score || (score === best.score && area < best.area))
            best = { index, score, area };
        });
        if (!best) continue;
        const entry = aligned.get(best.index) ?? { kind: lb.kind, regions: [], best: -1 };
        entry.regions.push(roundRegion(region));
        if (best.score > entry.best) Object.assign(entry, { kind: lb.kind, best: best.score });
        aligned.set(best.index, entry);
      }
    }
    for (const [index, a] of aligned)
      annotation.set(index, { source: "liteparse", kind: a.kind, regions: a.regions });
  }

  // Tables: standalone elements keyed by page + region; the caption nearby is the link to the text.
  const tables = input.liteparse ? liteTables(input.liteparse.result, rules) : [];
  const tableAt = new Map<number, Table[]>(); // caption block -> its tables
  const looseTables = new Map<number, Table[]>(); // page -> tables with no caption
  for (const t of tables) {
    const link = t.region ? linkCaption(t.region, captions, "table", maxGap) : undefined;
    const into = link ? tableAt : looseTables;
    const key = link ? link.block : t.page;
    into.set(key, [...(into.get(key) ?? []), t]);
  }

  // Figures: image candidates of every source; only one with a `Fig. N` caption in reach is a figure.
  const candidates: Candidate[] = [];
  const addCandidate = (source: string, region: BlockRegion) => {
    const twin = candidates.find(
      (k) => k.region.page === region.page && iou(k.region, region) >= rules.figures.dedupIou,
    );
    if (twin) twin.seenBy.add(source);
    else candidates.push({ source, seenBy: new Set([source]), region });
  };
  for (const source of rules.figures.sources) {
    if (source === "pdfjs-images")
      for (const pg of input.images?.pages ?? [])
        for (const r of pg.images) addCandidate("pdfjs", r);
    else if (source === "liteparse" && input.liteparse)
      for (const pg of input.liteparse.result.pages)
        for (const lb of pg.blocks ?? [])
          if (lb.kind === "figure" && lb.bbox)
            addCandidate("liteparse", { page: pg.pageNum, ...lb.bbox });
  }
  const figureAt = new Map<number, Candidate[]>(); // caption block -> its images
  const images: LayoutImage[] = [];
  for (const c of candidates) {
    const link = linkCaption(c.region, captions, "figure", rules.figures.captionLines * lineHeight);
    if (link) figureAt.set(link.block, [...(figureAt.get(link.block) ?? []), c]);
    else
      images.push({
        page: c.region.page,
        region: roundRegion(c.region),
        source: c.source,
        confidence: "low",
      });
  }

  // Assemble per page: a captioned table or figure takes the place of its caption block, so the text
  // stays the text of the text source and nothing is said twice.
  const tableBlock = (
    t: Table,
    caption: string,
    section: string,
    confidence: LayoutConfidence,
  ): LayoutBlock => ({
    kind: "table",
    section,
    caption,
    cells: t.cells,
    source: "liteparse",
    confidence,
    regions: t.region ? [roundRegion(t.region)] : [],
  });
  const pageNumbers = new Set<number>([
    ...blocks.map((b) => b.page),
    ...(input.images?.pages.map((p) => p.page) ?? []),
  ]);
  const sizes = new Map(input.images?.pages.map((p) => [p.page, p] as const));
  const pages: LayoutPage[] = [];
  for (const page of [...pageNumbers].sort((a, b) => a - b)) {
    const out: LayoutBlock[] = [];
    let lastSection = "";
    blocks.forEach((b, index) => {
      if (b.page !== page) return;
      lastSection = b.section;
      const regions = b.region ? [roundRegion(b.region)] : [];
      const mine = tableAt.get(index);
      const figs = figureAt.get(index);
      if (mine) {
        for (const [k, t] of mine.entries())
          out.push(tableBlock(t, k === 0 ? b.text : "", b.section, "high"));
        return;
      }
      if (figs) {
        const agree = figs.some((f) => f.seenBy.size >= 2);
        out.push({
          kind: "figure",
          section: b.section,
          text: b.text,
          source: figs[0]?.source ?? "pdfjs",
          confidence: agree ? "high" : "low",
          regions: figs.map((f) => roundRegion(f.region)),
        });
        return;
      }
      const ann = annotation.get(index);
      out.push({
        kind: b.kind,
        section: b.section,
        text: b.text,
        source: "pdfjs",
        confidence: ann ? "high" : "low",
        regions,
        ...(ann ? { layout: ann } : {}),
      });
    });
    if (rules.tables.keepUnlinked)
      for (const t of looseTables.get(page) ?? []) out.push(tableBlock(t, "", lastSection, "low"));
    const size = sizes.get(page);
    pages.push({
      page,
      ...(size ? { width: round(size.width), height: round(size.height) } : {}),
      blocks: out,
    });
  }

  const degraded = [
    ...(input.liteparse ? [] : (rules.degradedWithout.liteparse ?? [])),
    ...(input.images ? [] : ["figures"]),
  ];
  const drawings = (input.images?.pages ?? []).flatMap((page) =>
    (page.drawings ?? []).map(roundRegion),
  );
  return {
    format: PDF_LAYOUT_FORMAT,
    reader: rules.id,
    members: { pdfjs: input.pdfjs.version, liteparse: input.liteparse?.version ?? null },
    degraded,
    notServed: rules.notServed,
    pages,
    images,
    ...(drawings.length === 0 ? {} : { drawings }),
  };
}

// ---- the provider -----------------------------------------------------------------------------

const TIMEOUT_MS = PDF_LIMITS.timeoutMs * 6;

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("time limit exceeded")), TIMEOUT_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

export class LowFidelityProvider implements PdfStructureProvider {
  readonly id = "lowfi";
  readonly version = "1";
  private readonly rules: LowFiRules;
  private readonly loader: LiteLoader;
  private lite: Promise<LiteMember | undefined> | undefined;

  constructor(options: LowfiOptions = {}) {
    this.rules = options.rules ?? LOWFI_RULES;
    this.loader = options.liteparse ?? loadLiteparse;
  }

  private member(): Promise<LiteMember | undefined> {
    this.lite ??= this.loader().catch(() => undefined);
    return this.lite;
  }

  async availability(): Promise<PdfEngineAvailability> {
    const lib = await loadPdfjs();
    const lite = await this.member();
    return {
      status: "available",
      detail: lite
        ? `pdfjs-${lib.version}, liteparse-${lite.version}`
        : `pdfjs-${lib.version}; liteparse is missing, so tables and block regions are degraded`,
    };
  }

  async structure(pdf: Buffer): Promise<PdfStructureResult> {
    const text = await pdfjsTextExtractor.extract(pdf);
    if ("reason" in text) return { status: "failed", detail: text.reason };
    const lib = await loadPdfjs();
    const images = await withTimeout(readImages(pdf)).catch(() => undefined);
    const member = await this.member();
    const liteparse = member
      ? await withTimeout(member.parse(pdf)).then(
          (result) => ({ version: member.version, result }),
          () => undefined,
        )
      : undefined;
    const layout = routeLayout(
      { pdfjs: { version: lib.version, blocks: text.blocks }, images, liteparse },
      this.rules,
    );
    return {
      status: "ok",
      raw: {
        bytes: serializePdfLayout(layout),
        mediaType: ASSET_MEDIA_TYPE.pdfLayout,
        extractor: `${this.rules.id}+pdfjs-${lib.version}${liteparse ? `+liteparse-${liteparse.version}` : ""}`,
      },
    };
  }

  /** The header and references are not served by this reader: a plugin or the Node reference path does that. */
  async header(_pdf?: Buffer): Promise<PdfHeaderResult> {
    return { status: "unsupported" };
  }

  async references(_pdf?: Buffer): Promise<PdfReferencesResult> {
    return { status: "unsupported" };
  }
}

export const lowFidelityProvider: PdfStructureProvider = new LowFidelityProvider();
