/**
 * Text extraction by media type — ADR-0010 decisions 4 and 6.
 *
 * One interface, one extractor per format. The result is a plain-text
 * representation plus the blocks (title, heading, paragraph) with the character
 * ranges they occupy in it. That text is itself an asset: evidence in it is
 * addressed by character range (RFC 5147) over the stored text, with the
 * extractor named so offsets are never read against a different extraction.
 *
 * A media type without an extractor, or bytes the extractor cannot read, give
 * `not_extracted` with the reason. Nothing is guessed and nothing is dropped.
 */

import { sha256Bytes } from "./assets.js";
import { ASSET_MEDIA_TYPE } from "./records.js";

export type BlockKind = "title" | "abstract" | "heading" | "paragraph" | (string & {});

export interface TextBlock {
  readonly kind: BlockKind;
  /** Enclosing section titles joined by ` > `; empty outside any section. */
  readonly section: string;
  readonly text: string;
  /** Range in the extracted text: `text.slice(start, end) === block.text`. */
  readonly start: number;
  readonly end: number;
}

type Extraction = { text: string; blocks: readonly TextBlock[] } | { reason: string };

export interface TextExtractor {
  /** Name and version, for example `html-text@1`. A change of behaviour is a new id. */
  readonly id: string;
  /** May be asynchronous (a PDF reader runs a process); use `extractTextAsync` for those. */
  extract(data: Buffer): Extraction | Promise<Extraction>;
}

export type ExtractedText =
  | {
      readonly status: "extracted";
      readonly extractor: string;
      readonly text: string;
      /** sha256 of the UTF-8 bytes of `text`, the asset id offsets are valid against. */
      readonly textHash: string;
      readonly blocks: readonly TextBlock[];
    }
  | { readonly status: "not_extracted"; readonly reason: string };

const SEPARATOR = "\n\n";

interface PendingBlock {
  kind: BlockKind;
  section: string;
  text: string;
}

function collapse(raw: string): string {
  return raw.replace(/[\s ]+/g, " ").trim();
}

function assemble(pending: readonly PendingBlock[]): { text: string; blocks: TextBlock[] } {
  const blocks: TextBlock[] = [];
  let text = "";
  for (const block of pending) {
    if (text !== "") text += SEPARATOR;
    const start = text.length;
    text += block.text;
    blocks.push({ ...block, start, end: text.length });
  }
  return { text, blocks };
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  euro: "€",
  copy: "©",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  laquo: "«",
  raquo: "»",
  minus: "−",
  times: "×",
};

function decodeEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith("#")) {
      const code =
        body[1]?.toLowerCase() === "x" ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

interface Token {
  readonly kind: "open" | "close" | "text";
  readonly name: string;
  readonly text: string;
  readonly selfClosing: boolean;
}

/** A tolerant tag tokenizer. Comments, doctype and processing instructions are dropped. */
function* tokenize(source: string): Generator<Token> {
  const pattern =
    /<!--[\s\S]*?-->|<![^>]*>|<\?[\s\S]*?\?>|<(\/?)([a-zA-Z][\w:.-]*)([^>]*?)(\/?)>|([^<]+|<)/g;
  for (const match of source.matchAll(pattern)) {
    if (match[5] !== undefined) {
      yield { kind: "text", name: "", text: match[5], selfClosing: false };
    } else if (match[2] !== undefined) {
      const name = match[2].toLowerCase();
      yield match[1] === "/"
        ? { kind: "close", name, text: "", selfClosing: false }
        : { kind: "open", name, text: "", selfClosing: match[4] === "/" };
    }
  }
}

const HTML_SKIP = new Set(["script", "style", "noscript", "template", "svg", "head", "nav"]);
const HTML_BREAK = new Set([
  "p",
  "div",
  "section",
  "article",
  "main",
  "aside",
  "header",
  "footer",
  "li",
  "ul",
  "ol",
  "tr",
  "table",
  "blockquote",
  "pre",
  "figure",
  "figcaption",
  "dd",
  "dt",
  "dl",
  "br",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);
const HTML_HEADING = /^h[1-6]$/;

const htmlText: TextExtractor = {
  id: "html-text@1",
  extract(data) {
    const pending: PendingBlock[] = [];
    let buffer = "";
    let heading = false;
    let skipping: string | undefined;
    let skipDepth = 0;
    const flush = () => {
      const text = collapse(decodeEntities(buffer));
      if (text !== "") pending.push({ kind: heading ? "heading" : "paragraph", section: "", text });
      buffer = "";
    };
    for (const token of tokenize(data.toString("utf8"))) {
      if (skipping !== undefined) {
        if (token.name === skipping && !token.selfClosing) {
          if (token.kind === "open") skipDepth++;
          else if (token.kind === "close" && --skipDepth === 0) skipping = undefined;
        }
        continue;
      }
      if (token.kind === "text") buffer += token.text;
      else if (token.kind === "open" && HTML_SKIP.has(token.name) && !token.selfClosing) {
        flush();
        skipping = token.name;
        skipDepth = 1;
      } else if (HTML_BREAK.has(token.name)) {
        flush();
        if (HTML_HEADING.test(token.name)) heading = token.kind === "open";
      }
    }
    flush();
    if (pending.length === 0) return { reason: "html has no visible text" };
    return assemble(pending);
  },
};

const JATS_SKIP = new Set([
  "ref-list",
  "fn-group",
  "table-wrap",
  "fig",
  "graphic",
  "disp-formula",
  "inline-formula",
  "contrib-group",
  "aff",
]);
const JATS_BLOCK = new Set(["p", "title", "article-title"]);

const jatsText: TextExtractor = {
  id: "jats-text@1",
  extract(data) {
    const source = data.toString("utf8");
    if (!/<article[\s>]/.test(source))
      return { reason: "not a JATS article: no <article> element" };
    const pending: PendingBlock[] = [];
    const sections: string[] = [];
    const stack: string[] = [];
    let buffer = "";
    let skipping: string | undefined;
    let skipDepth = 0;
    const inside = (name: string) => stack.includes(name);
    const emit = (name: string) => {
      const text = collapse(decodeEntities(buffer));
      buffer = "";
      if (text === "") return;
      if (name === "article-title" && inside("front")) {
        pending.push({ kind: "title", section: "", text });
      } else if (name === "title" && inside("sec") && !inside("abstract")) {
        sections[sections.length - 1] = text;
        pending.push({ kind: "heading", section: sections.join(" > "), text });
      } else if (name === "p" && inside("abstract")) {
        pending.push({ kind: "abstract", section: "Abstract", text });
      } else if (name === "p" && inside("body")) {
        pending.push({ kind: "paragraph", section: sections.join(" > "), text });
      }
    };
    for (const token of tokenize(source)) {
      if (skipping !== undefined) {
        if (token.name === skipping && !token.selfClosing) {
          if (token.kind === "open") skipDepth++;
          else if (token.kind === "close" && --skipDepth === 0) skipping = undefined;
        }
        continue;
      }
      if (token.kind === "text") {
        buffer += token.text;
        continue;
      }
      if (token.kind === "open") {
        if (JATS_SKIP.has(token.name) && !token.selfClosing) {
          skipping = token.name;
          skipDepth = 1;
          continue;
        }
        if (JATS_BLOCK.has(token.name)) buffer = "";
        if (token.name === "sec") sections.push("");
        if (!token.selfClosing) stack.push(token.name);
      } else {
        if (JATS_BLOCK.has(token.name)) emit(token.name);
        const at = stack.lastIndexOf(token.name);
        if (at >= 0) stack.length = at;
        if (token.name === "sec") sections.pop();
      }
    }
    if (pending.length === 0) return { reason: "jats article has no extractable text" };
    return assemble(pending);
  },
};

const plainText: TextExtractor = {
  id: "plain-text@1",
  extract(data) {
    const pending: PendingBlock[] = data
      .toString("utf8")
      .split(/\n\s*\n/)
      .map((part) => collapse(part))
      .filter((part) => part !== "")
      .map((part) => ({ kind: "paragraph", section: "", text: part }));
    if (pending.length === 0) return { reason: "the text is empty" };
    return assemble(pending);
  },
};

const extractors = new Map<string, TextExtractor>([
  [ASSET_MEDIA_TYPE.text, plainText],
  [ASSET_MEDIA_TYPE.html, htmlText],
  [ASSET_MEDIA_TYPE.jats, jatsText],
]);

/**
 * Add or replace the extractor for a media type, for example the PDF one from the harness.
 * Returns a function that puts back what was there, so a caller can scope the change.
 */
export function registerTextExtractor(mediaType: string, extractor: TextExtractor): () => void {
  const previous = extractors.get(mediaType);
  extractors.set(mediaType, extractor);
  return () => {
    if (previous === undefined) extractors.delete(mediaType);
    else extractors.set(mediaType, previous);
  };
}

function finish(extractor: TextExtractor, result: Extraction): ExtractedText {
  if ("reason" in result)
    return { status: "not_extracted", reason: `${extractor.id}: ${result.reason}` };
  return {
    status: "extracted",
    extractor: extractor.id,
    text: result.text,
    textHash: sha256Bytes(Buffer.from(result.text, "utf8")),
    blocks: result.blocks,
  };
}

/** Synchronous extraction. A format whose extractor is asynchronous is reported, not run. */
export function extractText(mediaType: string, data: Buffer): ExtractedText {
  const extractor = extractors.get(mediaType);
  if (extractor === undefined)
    return { status: "not_extracted", reason: `no extractor for ${mediaType}` };
  try {
    const result = extractor.extract(data);
    if (result instanceof Promise) {
      result.catch(() => {});
      return {
        status: "not_extracted",
        reason: `${extractor.id} is asynchronous: use extractTextAsync`,
      };
    }
    return finish(extractor, result);
  } catch (error) {
    return {
      status: "not_extracted",
      reason: `${extractor.id} failed: ${(error as Error).message}`,
    };
  }
}

/** Extraction that also runs asynchronous extractors. */
export async function extractTextAsync(mediaType: string, data: Buffer): Promise<ExtractedText> {
  const extractor = extractors.get(mediaType);
  if (extractor === undefined)
    return { status: "not_extracted", reason: `no extractor for ${mediaType}` };
  try {
    return finish(extractor, await extractor.extract(data));
  } catch (error) {
    return {
      status: "not_extracted",
      reason: `${extractor.id} failed: ${(error as Error).message}`,
    };
  }
}
