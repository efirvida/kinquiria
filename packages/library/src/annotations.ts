/**
 * Annotations on a PDF as anchored notes (ADR-0056, ADR-0013 decision 8). The model is pure: a note
 * is a Markdown file whose front matter carries the anchor, and this module writes and reads that
 * text and re-places an anchor in a new revision of the PDF. Nothing here touches the disk.
 *
 * Since ADR-0063 step 2 an annotation is a `source-passage` note of `@kinquiria/core`: it is written with
 * core's `formatNote`, and `annotationToNote` / `noteToAnnotation` convert between that and the
 * `AnnotationRecord` the relocation code works on. There is no other format: a file that is not such a note
 * is not an annotation.
 */
import {
  countQuoteMatches,
  formatNote,
  type Note,
  type PageWords,
  parseNote,
  type Reference,
} from "@kinquiria/core/notes";

export const ANNOTATION_KINDS = ["highlight", "note"] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

/** The five colours of a person's highlight (ADR-0056 decision 15). Absent on a record means the default. */
export const ANNOTATION_COLORS = ["yellow", "green", "blue", "pink", "orange"] as const;
export type AnnotationColor = (typeof ANNOTATION_COLORS)[number];
export const DEFAULT_ANNOTATION_COLOR: AnnotationColor = "yellow";
export const isAnnotationColor = (value: unknown): value is AnnotationColor =>
  typeof value === "string" && (ANNOTATION_COLORS as readonly string[]).includes(value);

/** RFC 3778, the fragment syntax of a PDF (ADR-0006). */
export const PDF_FRAGMENT_SPEC = "http://tools.ietf.org/rfc/rfc3778";
const CONTEXT = 32;

export type Rect = readonly [x: number, y: number, width: number, height: number];

export interface FragmentSelector {
  readonly type: "FragmentSelector";
  readonly conformsTo: typeof PDF_FRAGMENT_SPEC;
  readonly value: string;
}
export interface TextQuoteSelector {
  readonly type: "TextQuoteSelector";
  readonly exact: string;
  readonly prefix?: string;
  readonly suffix?: string;
}
export type Selector = FragmentSelector | TextQuoteSelector;

export interface PdfAnchor {
  /** `sha256:` of the exact bytes that were read. */
  readonly asset: string;
  /** 1-based. */
  readonly page: number;
  readonly selectors: readonly Selector[];
  /** PDF points at scale 1, origin at the top left of the page as displayed; one per line. */
  readonly rects: readonly Rect[];
}

export interface AnnotationRecord {
  readonly id: string;
  readonly kind: AnnotationKind;
  readonly author: "person" | "agent";
  readonly created: string;
  readonly updated: string;
  /** The library reference the PDF belongs to, or the project file; one of the two. */
  readonly ref?: string;
  readonly file?: string;
  readonly anchor: PdfAnchor;
  /** What the person wrote; empty for a highlight. */
  readonly text: string;
  /** The title the person gave the note; most annotations have none. */
  readonly title?: string;
  /** The colour of the highlight; absent is the default (yellow). */
  readonly color?: AnnotationColor;
  /** The person's own tags (ADR-0030 decisions 2 and 5): free text, kept as written. */
  readonly tags?: readonly string[];
  /** Who answers for the note (ADR-0063 `origin.actor`); the writer fills it in when a record has none. */
  readonly actor?: { readonly id: string; readonly session?: string };
  /** The `project.id` of the project the note was made in (ADR-0063 `origin.project`); the writer fills it in. */
  readonly project?: string;
}

/** Who answers for a note and the project it is made in (ADR-0063 `origin`). */
export interface NoteOrigin {
  readonly actor: { readonly id: string; readonly session?: string };
  readonly project: string;
}

export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 60;

/**
 * A tag of the vocabulary is written by its id (ADR-0030 decision 2), as the link every other file writes
 * (`vocabulary-refs.ts`): `[[term:<library>/<id>|<label>]]`, `kw:` for a keyword, `theme:` for a theme. The label is what
 * the note says; a rename or a merge in the vocabulary never changes it. Any other text is a free tag.
 */
const BOUND_TAG =
  /^\[\[((?:kw:[^/\]|#]+\/[^\]|]+|(?:term|theme):[^/\]|#]+\/[^\]|#]+))\|([^\]|]+)\]\]$/;

/** The words of a stored tag: what every reader shows and compares. */
export const tagLabel = (tag: string): string => BOUND_TAG.exec(tag.trim())?.[2]?.trim() ?? tag;

/** What a stored tag is bound to (`term:<library>/<id>`), or undefined for a free one. */
export const tagRef = (tag: string): string | undefined => BOUND_TAG.exec(tag.trim())?.[1];

/** A tag bound to an item of the vocabulary; the plain label when the link cannot hold the two. */
export function boundTag(ref: string, label: string): string {
  const written = `[[${ref}|${label}]]`;
  return tagRef(written) === ref && tagLabel(written) === label ? written : label;
}

/**
 * The comparison key of a free tag (ADR-0030 decision 5): case, Unicode form, hyphens, dashes and
 * punctuation are folded; a plural `s` is not. Only the grouping uses it; the text is kept.
 */
export function tagKey(tag: string): string {
  const key = tag
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{Pd}_/\\]/gu, " ")
    .replace(/[^\p{L}\p{N}+#\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word !== "")
    .join(" ");
  return key === "" ? tag.normalize("NFKC").toLowerCase().trim() : key;
}

/** Trim, drop empties, de-duplicate by `tagKey` (the first spelling stays); beyond the limits, cut. */
export function cleanTags(tags: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== "string") continue;
    const whole = raw.replace(/\s+/g, " ").trim();
    const tag = tagRef(whole) === undefined ? whole.slice(0, MAX_TAG_LENGTH).trim() : whole;
    const key = tagKey(tagLabel(tag));
    if (tag === "" || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length === MAX_TAGS) break;
  }
  return out;
}

/** Why a list of tags from a person is refused, or undefined when it is acceptable. */
export function tagsProblem(tags: readonly string[]): string | undefined {
  const kept = new Set<string>();
  for (const raw of tags) {
    const tag = tagLabel(raw.replace(/\s+/g, " ").trim());
    if (tag.length > MAX_TAG_LENGTH) return `a tag has at most ${MAX_TAG_LENGTH} characters`;
    if (tag !== "") kept.add(tagKey(tag));
  }
  return kept.size > MAX_TAGS ? `at most ${MAX_TAGS} tags` : undefined;
}

/** The `tags` of a note's front matter, as a flow list (`["a", "b"]`) or a block list (`- a`). */
export function readTagsField(frontMatter: string): string[] {
  const lines = frontMatter.split(/\r?\n/);
  const at = lines.findIndex((line) => /^tags\s*:/.test(line));
  if (at < 0) return [];
  const value = (lines[at] ?? "").replace(/^tags\s*:/, "").trim();
  const unquote = (item: string) => {
    const text = item.trim();
    if (text.startsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(text);
        if (typeof parsed === "string") return parsed;
      } catch {
        /* fall through to the raw text */
      }
    }
    return text.replace(/^'(.*)'$/, "$1");
  };
  if (value.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? cleanTags(parsed) : [];
    } catch {
      return cleanTags(
        value
          .replace(/^\[|\]$/g, "")
          .split(",")
          .map(unquote),
      );
    }
  }
  if (value !== "") return cleanTags([unquote(value)]);
  const items: string[] = [];
  for (const line of lines.slice(at + 1)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item === null) break;
    items.push(unquote(item[1] ?? ""));
  }
  return cleanTags(items);
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The union of the rectangles as `x,y,w,h`. */
export function unionRect(rects: readonly Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y, w, h] of rects) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + w);
    y1 = Math.max(y1, y + h);
  }
  return [round(x0), round(y0), round(x1 - x0), round(y1 - y0)];
}

/** Build the ADR-0006 anchor of a selection: the page fragment, and the quote when there is text. */
export function buildAnchor(input: {
  asset: string;
  page: number;
  rects: readonly Rect[];
  /** The page's text and where the selection starts in it; absent for a region with no text. */
  quote?: { pageText: string; start: number; end: number };
}): PdfAnchor {
  const box = unionRect(input.rects);
  const selectors: Selector[] = [
    {
      type: "FragmentSelector",
      conformsTo: PDF_FRAGMENT_SPEC,
      value: `page=${input.page}${box === undefined ? "" : `&viewrect=${box.join(",")}`}`,
    },
  ];
  if (input.quote !== undefined) {
    const { pageText, start, end } = input.quote;
    selectors.push({
      type: "TextQuoteSelector",
      exact: pageText.slice(start, end),
      prefix: pageText.slice(Math.max(0, start - CONTEXT), start),
      suffix: pageText.slice(end, end + CONTEXT),
    });
  }
  return {
    asset: input.asset,
    page: input.page,
    selectors,
    rects: input.rects.map(([x, y, w, h]) => [round(x), round(y), round(w), round(h)] as const),
  };
}

export const quoteOf = (anchor: PdfAnchor): TextQuoteSelector | undefined =>
  anchor.selectors.find((s): s is TextQuoteSelector => s.type === "TextQuoteSelector");

const isRect = (value: unknown): value is Rect =>
  Array.isArray(value) && value.length === 4 && value.every((n) => Number.isFinite(n));

/** A well-formed anchor, or undefined: everything that crosses the disk is checked. */
export function readAnchor(value: unknown): PdfAnchor | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.asset !== "string" || !/^sha256:[0-9a-f]{64}$/.test(v.asset)) return undefined;
  if (!Number.isSafeInteger(v.page) || (v.page as number) < 1) return undefined;
  if (!Array.isArray(v.selectors) || !Array.isArray(v.rects) || !v.rects.every(isRect))
    return undefined;
  const selectors: Selector[] = [];
  for (const raw of v.selectors) {
    const s = raw as Record<string, unknown> | null;
    if (s?.type === "FragmentSelector" && typeof s.value === "string")
      selectors.push({ type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: s.value });
    else if (s?.type === "TextQuoteSelector" && typeof s.exact === "string")
      selectors.push({
        type: "TextQuoteSelector",
        exact: s.exact,
        ...(typeof s.prefix === "string" ? { prefix: s.prefix } : {}),
        ...(typeof s.suffix === "string" ? { suffix: s.suffix } : {}),
      });
    else return undefined;
  }
  return { asset: v.asset, page: v.page as number, selectors, rects: v.rects as Rect[] };
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** An annotation record as the note of core's model it is (ADR-0063): the mapping is in the docs of each field. */
export function annotationToNote(record: AnnotationRecord): Note {
  // A note is never written without who answers for it (ADR-0063).
  if (record.actor === undefined || record.project === undefined)
    throw new Error(`annotation ${record.id} has no actor or project`);
  const { asset, page, selectors, rects } = record.anchor;
  // The page lives in the FragmentSelector (`page=N`), which is what a locator requires; a record whose
  // selectors lack it (never one built by `buildAnchor`) gets it added in front.
  const selectorsWithPage: Selector[] = selectors.some(
    (s) => s.type === "FragmentSelector" && pageOf(s.value) !== undefined,
  )
    ? [...selectors]
    : [
        { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: `page=${page}` },
        ...selectors,
      ];
  const tags = cleanTags(record.tags ?? []);
  const reference: Reference = {
    id: record.id,
    type: "source-passage",
    created: record.created,
    updated: record.updated,
    origin: {
      by: record.author,
      actor: record.actor,
      project: record.project,
      from: "pdf",
    },
    ...(record.title === undefined ? {} : { title: record.title }),
    ...(tags.length === 0 ? {} : { tags }),
    view: { mark: record.kind, ...(record.color === undefined ? {} : { color: record.color }) },
    anchor: {
      target: {
        ...(record.ref === undefined ? {} : { source: record.ref }),
        ...(record.file === undefined ? {} : { file: record.file }),
      },
      locator: { assetId: asset, selectors: selectorsWithPage },
      rects: rects.map(([x, y, w, h]) => [x, y, w, h] as const),
    },
  };
  return { reference, body: record.text.trim() };
}

const pageOf = (fragment: string): number | undefined => {
  const found = /(?:^|&)page=([1-9]\d*)(?:&|$)/.exec(fragment);
  return found === null ? undefined : Number(found[1]);
};

/** The annotation a note is, or undefined when it is not a note on a passage of a PDF. */
export function noteToAnnotation(note: Note): AnnotationRecord | undefined {
  const r = note.reference;
  if (r.type !== "source-passage") return undefined;
  const { target, locator, rects } = r.anchor;
  const selectors: Selector[] = [];
  let page: number | undefined;
  for (const s of locator.selectors) {
    if (s.type === "FragmentSelector" && s.conformsTo === PDF_FRAGMENT_SPEC) {
      page ??= pageOf(s.value);
      selectors.push({ type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: s.value });
    } else if (s.type === "TextQuoteSelector") {
      selectors.push({
        type: "TextQuoteSelector",
        exact: s.exact,
        ...(s.prefix === undefined ? {} : { prefix: s.prefix }),
        ...(s.suffix === undefined ? {} : { suffix: s.suffix }),
      });
    }
  }
  if (page === undefined) return undefined;
  const anchor = readAnchor({
    asset: locator.assetId,
    page,
    selectors,
    rects: (rects ?? []).map((rect) => [...rect]),
  });
  if (anchor === undefined) return undefined;
  const text = note.body.trim();
  const kind = r.view?.mark ?? (text === "" ? "highlight" : "note");
  const color = r.view?.color;
  const tags = cleanTags(r.tags ?? []);
  return {
    id: r.id,
    kind,
    author: r.origin.by,
    created: r.created,
    updated: r.updated ?? r.created,
    ...(target.source === undefined ? {} : { ref: target.source }),
    ...(target.file === undefined ? {} : { file: target.file }),
    actor: r.origin.actor,
    project: r.origin.project,
    anchor,
    text,
    ...(r.title === undefined ? {} : { title: r.title }),
    ...(isAnnotationColor(color) ? { color } : {}),
    ...(tags.length === 0 ? {} : { tags }),
  };
}

/** The note's file text, written with core's `formatNote` (ADR-0063). */
export function formatAnnotation(record: AnnotationRecord): string {
  return formatNote(annotationToNote(record));
}

/** Read a note file back; undefined when it is not a note on a passage of a PDF. */
export function parseAnnotation(text: string): AnnotationRecord | undefined {
  const parsed = parseNote(text);
  return "note" in parsed ? noteToAnnotation(parsed.note) : undefined;
}

/** A file-name stem from a title or a name. */
export function slugOf(text: string): string {
  const slug = oneLine(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return slug === "" ? "pdf" : slug;
}

export type Placement =
  | { readonly state: "anchored"; readonly page: number }
  | { readonly state: "moved"; readonly page: number; readonly samePage: boolean }
  /**
   * The quote is there but the place is not certain (ADR-0006, ADR-0056 amendment 2026-12-10): it is found
   * more than once, or far from its old page. `page` is the nearest place it was found, to look at first;
   * `matches` is how many places it was found in. A person decides; nothing is moved.
   */
  | {
      readonly state: "needs-review";
      readonly page: number;
      readonly reason: "found-more-than-once" | "far-from-old-position";
      readonly matches: number;
    }
  | { readonly state: "unresolved" };

/**
 * How many pages from its old page a quote may be found and still count as moved. A page added before it (a
 * cover, a table of contents, a longer abstract) shifts a passage by a few pages; further than that the same
 * words more likely belong to another passage, and a wrong silent move costs more than a review. Three is the
 * most a front-matter change usually adds; it is a limit on pages, as the annotation keeps no position within
 * its page.
 */
export const REANCHOR_MAX_PAGE_SHIFT = 3;

/**
 * Find an annotation of another revision in this one. An annotation whose asset is the open one is
 * `anchored`. Otherwise its quote is searched on every page, with the quote match of the locator check
 * (`countQuoteMatches` of `@kinquiria/core`): found once, within {@link REANCHOR_MAX_PAGE_SHIFT} pages of its old page, it is
 * `moved`; found more than once, or once but farther, it `needs-review`; found nowhere it is `unresolved`.
 * It is never dropped (ADR-0056 decision 3).
 */
export function reanchor(
  anchor: PdfAnchor,
  openAsset: string,
  pageText: (page: number) => string | PageWords | undefined,
  pages: number,
): Placement {
  if (anchor.asset === openAsset) return { state: "anchored", page: anchor.page };
  const quote = quoteOf(anchor);
  if (quote === undefined) return { state: "unresolved" };
  // Nearest pages first: a page inserted before shifts everything by a few.
  const order = Array.from({ length: pages }, (_, i) => i + 1).sort(
    (a, b) => Math.abs(a - anchor.page) - Math.abs(b - anchor.page) || a - b,
  );
  let matches = 0;
  let nearest: number | undefined;
  for (const page of order) {
    const text = pageText(page);
    const here = text === undefined ? 0 : countQuoteMatches(text, quote.exact);
    if (here === 0) continue;
    matches += here;
    nearest ??= page;
  }
  if (nearest === undefined) return { state: "unresolved" };
  if (matches > 1)
    return { state: "needs-review", page: nearest, reason: "found-more-than-once", matches };
  if (Math.abs(nearest - anchor.page) > REANCHOR_MAX_PAGE_SHIFT)
    return { state: "needs-review", page: nearest, reason: "far-from-old-position", matches };
  return { state: "moved", page: nearest, samePage: nearest === anchor.page };
}

/** The words of a note without its displayed equations, for where only words are drawn: a name, a line of a list. */
export const withoutEquations = (text: string): string =>
  text.replace(/\$\$[\s\S]+?\$\$/g, " ").trim();
