/**
 * Annotations on a PDF as anchored notes (ADR-0056, ADR-0013 decision 8). The model is pure: a note
 * is a Markdown file whose front matter carries the anchor, and this module writes and reads that
 * text and re-places an anchor in a new revision of the PDF. Nothing here touches the disk.
 */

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
  /** The colour of the highlight; absent is the default (yellow). */
  readonly color?: AnnotationColor;
  /** The person's own tags (ADR-0030 decisions 2 and 5): free text, kept as written. */
  readonly tags?: readonly string[];
}

export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 60;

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
    const tag = raw.replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LENGTH).trim();
    if (tag === "" || seen.has(tagKey(tag))) continue;
    seen.add(tagKey(tag));
    out.push(tag);
    if (out.length === MAX_TAGS) break;
  }
  return out;
}

/** Why a list of tags from a person is refused, or undefined when it is acceptable. */
export function tagsProblem(tags: readonly string[]): string | undefined {
  const kept = new Set<string>();
  for (const raw of tags) {
    const tag = raw.replace(/\s+/g, " ").trim();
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

/** The note's file text. The `>` block repeats the quote; it is regenerated, never read back as the body. */
export function formatAnnotation(record: AnnotationRecord): string {
  const head = [
    "---",
    `id: ${record.id}`,
    `kind: ${record.kind}`,
    `author: ${record.author}`,
    ...(record.color === undefined ? [] : [`color: ${record.color}`]),
    ...(cleanTags(record.tags ?? []).length === 0
      ? []
      : [`tags: ${JSON.stringify(cleanTags(record.tags ?? []))}`]),
    `created: ${record.created}`,
    `updated: ${record.updated}`,
    ...(record.ref === undefined ? [] : [`ref: ${record.ref}`]),
    ...(record.file === undefined ? [] : [`file: ${JSON.stringify(record.file)}`]),
    `anchor: ${JSON.stringify(record.anchor)}`,
    "---",
    "",
  ];
  const quote = quoteOf(record.anchor)?.exact;
  const quoted =
    quote === undefined || quote === ""
      ? []
      : [...quote.split(/\r?\n/).map((line) => `> ${line}`.trimEnd()), ""];
  const body = record.text.trim() === "" ? [] : [record.text.trim(), ""];
  return [...head, ...quoted, ...body].join("\n");
}

/** Read a note file back; undefined when it is not an annotation (no valid `anchor`). */
export function parseAnnotation(text: string): AnnotationRecord | undefined {
  const found = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (found === null) return undefined;
  const fields = new Map<string, string>();
  for (const line of (found[1] ?? "").split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at > 0) fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  const id = fields.get("id");
  const kind = fields.get("kind");
  const raw = fields.get("anchor");
  if (id === undefined || raw === undefined) return undefined;
  if (kind !== "highlight" && kind !== "note") return undefined;
  let anchor: PdfAnchor | undefined;
  try {
    anchor = readAnchor(JSON.parse(raw));
  } catch {
    return undefined;
  }
  if (anchor === undefined) return undefined;
  const file = fields.get("file");
  let fileName: string | undefined;
  if (file !== undefined) {
    try {
      const parsed: unknown = JSON.parse(file);
      fileName = typeof parsed === "string" ? parsed : file;
    } catch {
      fileName = file;
    }
  }
  // The body is what follows the regenerated quote block.
  const lines = (found[2] ?? "").split(/\r?\n/);
  let from = 0;
  while (from < lines.length && (lines[from]?.startsWith(">") || lines[from]?.trim() === ""))
    from += 1;
  const created = fields.get("created") ?? "";
  const ref = fields.get("ref");
  const color = fields.get("color");
  const tags = readTagsField(found[1] ?? "");
  return {
    id,
    kind,
    author: fields.get("author") === "agent" ? "agent" : "person",
    created,
    updated: fields.get("updated") ?? created,
    ...(ref === undefined ? {} : { ref }),
    ...(fileName === undefined ? {} : { file: fileName }),
    ...(isAnnotationColor(color) ? { color } : {}),
    ...(tags.length === 0 ? {} : { tags }),
    anchor,
    text: lines.slice(from).join("\n").trim(),
  };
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
  | { readonly state: "unresolved" };

const norm = (text: string) => text.replace(/\s+/g, " ").trim();

/** Where in `text` the quote is, preferring the place whose prefix and suffix agree. */
function locate(text: string, quote: TextQuoteSelector): boolean {
  const haystack = norm(text);
  const exact = norm(quote.exact);
  if (exact === "") return false;
  return haystack.includes(exact);
}

/**
 * Find an annotation of another revision in this one. An annotation whose asset is the open one is
 * `anchored`. Otherwise its quote is searched on its page, then on every other page; one that is
 * found nowhere is `unresolved`. It is never dropped (ADR-0056 decision 3).
 */
export function reanchor(
  anchor: PdfAnchor,
  openAsset: string,
  pageText: (page: number) => string | undefined,
  pages: number,
): Placement {
  if (anchor.asset === openAsset) return { state: "anchored", page: anchor.page };
  const quote = quoteOf(anchor);
  if (quote === undefined) return { state: "unresolved" };
  const own = pageText(anchor.page);
  if (own !== undefined && locate(own, quote))
    return { state: "moved", page: anchor.page, samePage: true };
  // Nearest pages first: a page inserted before shifts everything by a few.
  const order = Array.from({ length: pages }, (_, i) => i + 1)
    .filter((page) => page !== anchor.page)
    .sort((a, b) => Math.abs(a - anchor.page) - Math.abs(b - anchor.page) || a - b);
  for (const page of order) {
    const text = pageText(page);
    if (text !== undefined && locate(text, quote)) return { state: "moved", page, samePage: false };
  }
  return { state: "unresolved" };
}
