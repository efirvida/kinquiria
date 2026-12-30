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

import {
  articleBlocks,
  ELSEVIER_DIALECT,
  elements,
  HTML_DIALECT,
  JATS_DIALECT,
  proseOf,
  tableText,
  type XmlElement,
} from "./article-text.js";
import { sha256Bytes } from "./assets.js";
import { ASSET_MEDIA_TYPE } from "./records.js";

export type BlockKind = "title" | "abstract" | "heading" | "paragraph" | (string & {});

/**
 * A rectangle on one PDF page, in one engine-neutral system: PDF points (1/72 in), ORIGIN AT THE
 * TOP-LEFT of the page's CropBox, y growing downward; `x`, `y` are the box's top-left corner.
 * Every structure provider converts into it: GROBID already reports it, while pdf_oxide and
 * poppler report a bottom-left origin and must flip `y = pageHeight - y - height`.
 */
export interface BlockRegion {
  /** 1-based. */
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TextBlock {
  readonly kind: BlockKind;
  /** Enclosing section titles joined by ` > `; empty outside any section. */
  readonly section: string;
  readonly text: string;
  /** Range in the extracted text: `text.slice(start, end) === block.text`. */
  readonly start: number;
  readonly end: number;
  /** 1-based PDF pages the block lies on, when the source gives coordinates (GROBID TEI). */
  readonly pages?: readonly number[];
  /** The source's own coordinates, `page,x,y,width,height;…` in PDF points, kept verbatim. */
  readonly coords?: string;
  /** Where the block lies on the PDF, in order, in the `BlockRegion` system; for a later look at the page. */
  readonly regions?: readonly BlockRegion[];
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
  pages?: readonly number[];
  coords?: string;
  regions?: readonly BlockRegion[];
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

export function decodeEntities(raw: string): string {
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
/** What means nothing without its marks. */
const HTML_MARKED = new Set(["sup", "math", "table"]);

/** The element that opens at `start`, and where it closes; what it never closes, the end of the page closes. */
function subtree(tokens: readonly Token[], start: number): { node: XmlElement; end: number } {
  const node: XmlElement = { name: tokens[start]?.name ?? "", children: [] };
  const open = [node];
  let at = start + 1;
  for (; at < tokens.length && open.length > 0; at++) {
    const token = tokens[at] as Token;
    if (token.kind === "text") open.at(-1)?.children.push(decodeEntities(token.text));
    else if (token.kind === "open") {
      const child: XmlElement = { name: token.name, children: [] };
      open.at(-1)?.children.push(child);
      if (!token.selfClosing && !VOID.has(token.name)) open.push(child);
    } else {
      const closed = open.findLastIndex(({ name }) => name === token.name);
      if (closed >= 0) open.length = closed;
    }
  }
  return { node, end: at - 1 };
}
const VOID = new Set(["br", "hr", "img", "input", "col", "wbr", "source", "area", "embed"]);
/** A table that has data: one that only places the parts of a page has sections, or other tables, inside. */
const hasData = (node: XmlElement): boolean => {
  const inside = (part: XmlElement): XmlElement[] =>
    elements(part).flatMap((child) => [child, ...inside(child)]);
  const names = inside(node).map(({ name }) => name);
  return (
    names.filter((name) => name === "tr").length > 1 &&
    !names.some((name) => name === "table" || HTML_HEADING.test(name))
  );
};

/** Version 2 keeps the exponents, the formulas and the cells of tables apart, where version 1 ran them together. */
const htmlReader = (id: string, marks: boolean): TextExtractor => ({
  id,
  extract(data) {
    const pending: PendingBlock[] = [];
    let buffer = "";
    // The headings that are open, by their level. `h1` is the name of the page, not a section of it.
    const under: (string | undefined)[] = [];
    let level = 0;
    let skipping: string | undefined;
    let skipDepth = 0;
    // Nothing is raised over nothing: the mark of a note that begins a line.
    const lineOf = (text: string) => (marks ? text.replace(/(^|\s)\^/g, "$1") : text);
    const flush = () => {
      const text = lineOf(collapse(decodeEntities(buffer)));
      buffer = "";
      if (text === "") return;
      if (level > 0) {
        under.length = level;
        under[level] = text;
      }
      const section = under.slice(2).filter(Boolean).join(" > ");
      pending.push({ kind: level > 0 ? "heading" : "paragraph", section, text });
    };
    const tokens = [...tokenize(data.toString("utf8"))];
    let linked = 0;
    for (let at = 0; at < tokens.length; at++) {
      const token = tokens[at] as Token;
      if (skipping !== undefined) {
        if (token.name === skipping && !token.selfClosing) {
          if (token.kind === "open") skipDepth++;
          else if (token.kind === "close" && --skipDepth === 0) skipping = undefined;
        }
        continue;
      }
      if (marks && token.name === "a") linked += token.kind === "open" ? 1 : linked > 0 ? -1 : 0;
      if (marks && token.kind === "open" && !token.selfClosing && HTML_MARKED.has(token.name)) {
        const { node, end } = subtree(tokens, at);
        if (token.name === "table") {
          if (hasData(node)) {
            flush();
            const text = tableText(node);
            const section = under.slice(2).filter(Boolean).join(" > ");
            if (text !== "") pending.push({ kind: "table", section, text });
            at = end;
            continue;
          }
        } else {
          // What the marks gave is text, not entities to read again.
          buffer += proseOf(node, HTML_DIALECT, linked > 0).replaceAll("&", "&amp;");
          at = end;
          continue;
        }
      }
      if (token.kind === "text") buffer += token.text;
      else if (token.kind === "open" && HTML_SKIP.has(token.name) && !token.selfClosing) {
        flush();
        skipping = token.name;
        skipDepth = 1;
      } else if (HTML_BREAK.has(token.name)) {
        flush();
        if (HTML_HEADING.test(token.name))
          level = token.kind === "open" ? Number(token.name[1]) : 0;
      }
    }
    flush();
    if (pending.length === 0) return { reason: "html has no visible text" };
    return assemble(pending);
  },
});
const htmlText = htmlReader("html-text@2", true);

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

/** Version 1 left out the tables, the captions, the formulas and the references, and ran the exponents into their numbers. */
const firstJatsText: TextExtractor = {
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

const jatsText: TextExtractor = {
  id: "jats-text@2",
  extract(data) {
    // What CDATA holds is text as it is, and the reader of marks passes over it.
    const source = data
      .toString("utf8")
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text: string) =>
        text.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
      );
    const tokens = [...tokenize(source)];
    const start = tokens.findIndex(({ kind, name }) => kind === "open" && name === "article");
    if (start < 0) return { reason: "not a JATS article: no <article> element" };
    const { node } = subtree(tokens, start);
    const title = descendant(
      descendant(node, "front") ?? { name: "", children: [] },
      "article-title",
    );
    const name = title === undefined ? "" : collapse(proseOf(title, JATS_DIALECT));
    const blocks = articleBlocks(node, JATS_DIALECT);
    if (name === "" && blocks.length === 0)
      return { reason: "jats article has no extractable text" };
    return assemble([
      ...(name === "" ? [] : [{ kind: "title", section: "", text: name }]),
      ...blocks,
    ]);
  },
};

/** A small, non-recovering XML reader: no DTDs or external entity resolution. Attributes are not kept. */
export function parseXml(data: Buffer): XmlElement | undefined {
  const source = data.toString("utf8").replace(/^﻿/, "");
  const stack: XmlElement[] = [];
  let root: XmlElement | undefined;
  const pattern =
    /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[A-Za-z_][\w:.-]*(?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*\/?>|[^<]+/gy;
  let offset = 0;
  while (offset < source.length) {
    pattern.lastIndex = offset;
    const match = pattern.exec(source);
    if (match === null) return undefined;
    const token = match[0];
    offset = pattern.lastIndex;
    if (token.startsWith("<!--") || token.startsWith("<?")) continue;
    if (token.startsWith("<![CDATA[")) {
      if (stack.length === 0) return undefined;
      stack[stack.length - 1]?.children.push(token.slice(9, -3));
    } else if (token.startsWith("</")) {
      const name = token.slice(2, -1).trim();
      if (stack.pop()?.name !== name) return undefined;
    } else if (token.startsWith("<")) {
      const name = /^<([\w:.-]+)/.exec(token)?.[1];
      if (name === undefined) return undefined;
      const element: XmlElement = { name, children: [] };
      const parent = stack[stack.length - 1];
      if (parent !== undefined) parent.children.push(element);
      else if (root !== undefined) return undefined;
      else root = element;
      if (!token.endsWith("/>")) stack.push(element);
    } else {
      // Undefined entities are not valid XML; do not silently accept an HTML/error response.
      if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(token)) return undefined;
      const parent = stack[stack.length - 1];
      if (parent !== undefined) parent.children.push(decodeEntities(token));
      else if (token.trim() !== "") return undefined;
    }
  }
  return stack.length === 0 ? root : undefined;
}

function parseElsevierXml(data: Buffer): XmlElement | undefined {
  const root = parseXml(data);
  return root?.name === "full-text-retrieval-response" ? root : undefined;
}

function descendant(node: XmlElement, name: string): XmlElement | undefined {
  if (node.name === name) return node;
  for (const child of elements(node)) {
    const found = descendant(child, name);
    if (found !== undefined) return found;
  }
  return undefined;
}

const ELSEVIER_SKIP = new Set([
  "ce:bibliography",
  "xocs:references",
  "ce:table",
  "ce:figure",
  "ce:fig",
  "ce:display",
  "ce:formula",
  "ce:disp-formula",
  "ce:inline-formula",
  "ce:displayed-formula",
  "ce:graphic",
  "ce:footnote",
  "ce:float-anchor",
  "mml:math",
]);

function elsevierProse(node: XmlElement): string {
  if (ELSEVIER_SKIP.has(node.name)) return "";
  return node.children
    .map((child) => (typeof child === "string" ? child : elsevierProse(child)))
    .join("");
}

/** Undefined means malformed or not an Elsevier response; OA is asserted only by coredata. */
export function inspectElsevierXml(
  data: Buffer,
): { openAccess: boolean; hasFullText: boolean } | undefined {
  const root = parseElsevierXml(data);
  if (root === undefined) return undefined;
  const core = elements(root).find((node) => node.name === "coredata");
  if (core === undefined) return undefined;
  const flag = elements(core).find((node) => node.name === "openaccess");
  const original = elements(root).find((node) => node.name === "originalText");
  return {
    openAccess: flag !== undefined && collapse(elsevierProse(flag)) === "1",
    hasFullText: original !== undefined && descendant(original, "ce:sections") !== undefined,
  };
}

const elsevierText: TextExtractor = {
  id: "elsevier-xml@2",
  extract(data) {
    const root = parseElsevierXml(data);
    if (root === undefined) return { reason: "invalid Elsevier full-text XML" };
    const core = elements(root).find((node) => node.name === "coredata");
    const title = core === undefined ? undefined : descendant(core, "dc:title");
    const name = title === undefined ? "" : collapse(proseOf(title, ELSEVIER_DIALECT));
    const original = elements(root).find((node) => node.name === "originalText");
    const blocks = original === undefined ? [] : articleBlocks(original, ELSEVIER_DIALECT);
    if (name === "" && blocks.length === 0)
      return { reason: "Elsevier response has no extractable text" };
    return assemble([
      ...(name === "" ? [] : [{ kind: "title", section: "", text: name }]),
      ...blocks,
    ]);
  },
};

/** Version 1 left out the same as `jats-text@1`. */
const firstElsevierText: TextExtractor = {
  id: "elsevier-xml@1",
  extract(data) {
    const root = parseElsevierXml(data);
    if (root === undefined) return { reason: "invalid Elsevier full-text XML" };
    const pending: PendingBlock[] = [];
    const core = elements(root).find((node) => node.name === "coredata");
    const title = core === undefined ? undefined : descendant(core, "dc:title");
    const add = (kind: BlockKind, section: string, node: XmlElement) => {
      const text = collapse(elsevierProse(node));
      if (text !== "") pending.push({ kind, section, text });
    };
    if (title !== undefined) add("title", "", title);
    const walk = (node: XmlElement, sections: readonly string[], abstract = false) => {
      if (ELSEVIER_SKIP.has(node.name)) return;
      if (node.name === "ce:section") {
        const heading = elements(node).find((child) => child.name === "ce:section-title");
        const path = [...sections, heading === undefined ? "" : collapse(elsevierProse(heading))];
        if (heading !== undefined) add("heading", path.join(" > "), heading);
        for (const child of elements(node)) {
          if (child !== heading) walk(child, path, abstract);
        }
      } else if (node.name === "ce:para" || node.name === "ce:simple-para") {
        add(
          abstract ? "abstract" : "paragraph",
          abstract ? "Abstract" : sections.join(" > "),
          node,
        );
      } else {
        for (const child of elements(node))
          walk(child, sections, abstract || node.name === "ce:abstract");
      }
    };
    const original = elements(root).find((node) => node.name === "originalText");
    if (original !== undefined) walk(original, []);
    if (pending.length === 0) return { reason: "Elsevier response has no extractable text" };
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

/** Pages named by a `coords` attribute (`page,x,y,w,h;…`), unique and in order. */
function pagesOf(coords: readonly string[]): number[] {
  const pages = new Set<number>();
  for (const c of coords)
    for (const segment of c.split(";")) {
      const page = Number(segment.split(",")[0]);
      if (Number.isInteger(page) && page > 0) pages.add(page);
    }
  return [...pages].sort((a, b) => a - b);
}

/** Regions named by `page,x,y,w,h;…` entries, in order; a malformed entry is skipped. */
function regionsOf(coords: readonly string[]): BlockRegion[] {
  const regions: BlockRegion[] = [];
  for (const c of coords)
    for (const segment of c.split(";")) {
      const parts = segment.split(",").map((part) => part.trim());
      if (parts.length !== 5 || parts.some((part) => part === "")) continue;
      const [page, x, y, width, height] = parts.map(Number) as [
        number,
        number,
        number,
        number,
        number,
      ];
      if (![x, y, width, height].every(Number.isFinite) || width < 0 || height < 0) continue;
      if (Number.isInteger(page) && page > 0) regions.push({ page, x, y, width, height });
    }
  return regions;
}

const attr = (attrs: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];
const coordsIn = (fragment: string) =>
  [...fragment.matchAll(/\bcoords="([^"]*)"/g)].map((m) => m[1] as string);
const teiText = (fragment: string) => collapse(decodeEntities(fragment.replace(/<[^>]+>/g, " ")));

/**
 * GROBID's TEI (processFulltextDocument): title, abstract, headed sections with paragraphs and
 * formulas, figures and tables, each with the PDF pages its coordinates name, and the list of references (since
 * version 2). A table keeps its rows and columns as tab- and newline-separated text.
 */
const teiReader = (id: string, references: boolean): TextExtractor => ({
  id,
  extract(data) {
    const tei = data.toString("utf8");
    const body = /<body\b[^>]*>([\s\S]*?)<\/body>/.exec(tei)?.[1];
    if (body === undefined) return { reason: "no body in the TEI" };
    const pending: PendingBlock[] = [];
    const withPages = (block: PendingBlock, coords: readonly string[]): PendingBlock => {
      const pages = pagesOf(coords);
      const regions = regionsOf(coords);
      return {
        ...block,
        ...(pages.length > 0 ? { pages } : {}),
        ...(regions.length > 0 ? { regions } : {}),
      };
    };
    const title = /<titleStmt>[\s\S]*?<title\b[^>]*>([\s\S]*?)<\/title>/.exec(tei)?.[1];
    if (title && teiText(title)) pending.push({ kind: "title", section: "", text: teiText(title) });
    const abstract = /<abstract\b[^>]*>([\s\S]*?)<\/abstract>/.exec(tei)?.[1];
    if (abstract && teiText(abstract))
      pending.push(
        withPages({ kind: "abstract", section: "", text: teiText(abstract) }, coordsIn(abstract)),
      );
    for (const part of body.matchAll(
      /<div\b[^>]*>([\s\S]*?)<\/div>|<figure\b([^>]*)>([\s\S]*?)<\/figure>/g,
    )) {
      if (part[1] !== undefined) {
        let section = "";
        for (const el of part[1].matchAll(
          /<head\b([^>]*)>([\s\S]*?)<\/head>|<p\b[^>]*>([\s\S]*?)<\/p>|<formula\b([^>]*)>([\s\S]*?)<\/formula>/g,
        )) {
          if (el[2] !== undefined) {
            const n = attr(el[1] ?? "", "n");
            section = [n, teiText(el[2])].filter(Boolean).join(" ");
            const c = attr(el[1] ?? "", "coords");
            pending.push(
              withPages(
                { kind: "heading", section, text: section, ...(c ? { coords: c } : {}) },
                c ? [c] : [],
              ),
            );
          } else if (el[3] !== undefined) {
            const text = teiText(el[3]);
            if (text)
              pending.push(withPages({ kind: "paragraph", section, text }, coordsIn(el[3])));
          } else if (el[5] !== undefined) {
            const text = teiText(el[5]);
            const c = attr(el[4] ?? "", "coords");
            if (text)
              pending.push(
                withPages(
                  { kind: "formula", section, text, ...(c ? { coords: c } : {}) },
                  c ? [c] : [],
                ),
              );
          }
        }
      } else {
        const attrs = part[2] ?? "";
        const inner = part[3] ?? "";
        const isTable = attr(attrs, "type") === "table";
        const head = teiText(/<head\b[^>]*>([\s\S]*?)<\/head>/.exec(inner)?.[1] ?? "");
        const desc = teiText(/<figDesc\b[^>]*>([\s\S]*?)<\/figDesc>/.exec(inner)?.[1] ?? "");
        const rows = [...inner.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((r) =>
          [...(r[1] ?? "").matchAll(/<cell\b[^>]*>([\s\S]*?)<\/cell>/g)]
            .map((c) => teiText(c[1] ?? ""))
            .join("\t"),
        );
        const caption = [head, desc].filter(Boolean).join(" ");
        const text = [caption, ...(isTable ? rows : [])].filter(Boolean).join("\n");
        const c = attr(attrs, "coords");
        if (text)
          pending.push(
            withPages(
              {
                kind: isTable ? "table" : "figure",
                section: "",
                text,
                ...(c ? { coords: c } : {}),
              },
              c ? [c] : [],
            ),
          );
      }
    }
    if (!pending.some((b) => b.kind !== "title" && b.kind !== "abstract"))
      return { reason: "no body text in the TEI" };
    const list = references ? /<listBibl\b[^>]*>([\s\S]*?)<\/listBibl>/.exec(tei)?.[1] : undefined;
    const cited = [
      ...(list ?? "").matchAll(/<biblStruct\b[^>]*>([\s\S]*?)<\/biblStruct>/g),
    ].flatMap(([, one = ""], at) => {
      const raw = /<note\b[^>]*type="raw_reference"[^>]*>([\s\S]*?)<\/note>/.exec(one)?.[1];
      const text = teiText(raw ?? one);
      const year = /<date\b[^>]*\bwhen="(\d{4})/.exec(one)?.[1];
      if (text === "") return [];
      const said = year === undefined || text.includes(year) ? text : `${text} ${year}`;
      return [{ kind: "paragraph", section: "References", text: `[${at + 1}] ${said}` }];
    });
    if (cited.length > 0)
      pending.push({ kind: "heading", section: "References", text: "References" }, ...cited);
    return assemble(pending);
  },
});
export const grobidTeiText = teiReader("grobid-tei@2", true);

const extractors = new Map<string, TextExtractor>([
  [ASSET_MEDIA_TYPE.text, plainText],
  [ASSET_MEDIA_TYPE.html, htmlText],
  [ASSET_MEDIA_TYPE.jats, jatsText],
  [ASSET_MEDIA_TYPE.elsevierXml, elsevierText],
  [ASSET_MEDIA_TYPE.tei, grobidTeiText],
]);

/**
 * Every registered extractor by its id, with the media type it reads: the defaults above and the
 * ones kept only to read what an older extractor made. A text asset names its extractor, and it is
 * reproduced by that one, whatever is the default of the media type today.
 */
const byId = new Map<string, { mediaType: string; extractor: TextExtractor }>(
  [...extractors].map(([mediaType, extractor]) => [extractor.id, { mediaType, extractor }]),
);
/** The readers before today's, by the kind of document: they only read again what they made. */
const FORMER: readonly (readonly [string, TextExtractor])[] = [
  [ASSET_MEDIA_TYPE.html, htmlReader("html-text@1", false)],
  [ASSET_MEDIA_TYPE.jats, firstJatsText],
  [ASSET_MEDIA_TYPE.elsevierXml, firstElsevierText],
  [ASSET_MEDIA_TYPE.tei, teiReader("grobid-tei@1", false)],
];
for (const [mediaType, extractor] of FORMER) byId.set(extractor.id, { mediaType, extractor });

/** The reader of today for what an older one read; nothing for one that is still in use, or that is not known. */
export function newerExtractorId(id: string | undefined): string | undefined {
  const mediaType = id === undefined ? undefined : byId.get(id)?.mediaType;
  const current = mediaType === undefined ? undefined : extractors.get(mediaType)?.id;
  return current === id ? undefined : current;
}

/**
 * Add or replace the extractor for a media type, for example the PDF one from the harness.
 * Returns a function that puts back what was there, so a caller can scope the change.
 */
export function registerTextExtractor(mediaType: string, extractor: TextExtractor): () => void {
  const previous = extractors.get(mediaType);
  const previousById = byId.get(extractor.id);
  extractors.set(mediaType, extractor);
  byId.set(extractor.id, { mediaType, extractor });
  return () => {
    if (previous === undefined) extractors.delete(mediaType);
    else extractors.set(mediaType, previous);
    if (previousById === undefined) byId.delete(extractor.id);
    else byId.set(extractor.id, previousById);
  };
}

/**
 * Keep an extractor that is no longer the default of its media type, so the text assets it made can
 * still be reproduced (`extractTextWithAsync`). New extractions never use it. Returns the undo.
 */
export function registerLegacyTextExtractor(
  mediaType: string,
  extractor: TextExtractor,
): () => void {
  const previousById = byId.get(extractor.id);
  byId.set(extractor.id, { mediaType, extractor });
  return () => {
    if (previousById === undefined) byId.delete(extractor.id);
    else byId.set(extractor.id, previousById);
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

/** The extractor a stored text asset names, or why it cannot be used for these bytes. */
function named(
  extractorId: string,
  mediaType: string,
): { extractor: TextExtractor } | { reason: string } {
  const entry = byId.get(extractorId);
  if (entry === undefined)
    return {
      reason: `the extractor ${extractorId} that made this text is not registered, so it cannot be reproduced`,
    };
  if (entry.mediaType !== mediaType)
    return { reason: `${extractorId} reads ${entry.mediaType}, not ${mediaType}` };
  return { extractor: entry.extractor };
}

/** Synchronous extraction. A format whose extractor is asynchronous is reported, not run. */
export function extractText(mediaType: string, data: Buffer): ExtractedText {
  const extractor = extractors.get(mediaType);
  if (extractor === undefined)
    return { status: "not_extracted", reason: `no extractor for ${mediaType}` };
  return runSync(extractor, data);
}

function runSync(extractor: TextExtractor, data: Buffer): ExtractedText {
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

async function runAsync(extractor: TextExtractor, data: Buffer): Promise<ExtractedText> {
  try {
    return finish(extractor, await extractor.extract(data));
  } catch (error) {
    return {
      status: "not_extracted",
      reason: `${extractor.id} failed: ${(error as Error).message}`,
    };
  }
}

/** Extraction that also runs asynchronous extractors, with the media type's current default. */
export async function extractTextAsync(mediaType: string, data: Buffer): Promise<ExtractedText> {
  const extractor = extractors.get(mediaType);
  if (extractor === undefined)
    return { status: "not_extracted", reason: `no extractor for ${mediaType}` };
  return runAsync(extractor, data);
}

/**
 * Extraction by the extractor a stored text asset names, to reproduce that text. When that extractor
 * is not registered the answer is `not_extracted` and names it; nothing falls back to the default,
 * because another extractor would give other offsets. An asset that names no extractor (`undefined`)
 * is read with the media type's default, as before.
 */
export async function extractTextWithAsync(
  extractorId: string | undefined,
  mediaType: string,
  data: Buffer,
): Promise<ExtractedText> {
  if (extractorId === undefined) return extractTextAsync(mediaType, data);
  const found = named(extractorId, mediaType);
  if ("reason" in found) return { status: "not_extracted", reason: found.reason };
  return runAsync(found.extractor, data);
}

/** Synchronous variant of `extractTextWithAsync`. */
export function extractTextWith(
  extractorId: string | undefined,
  mediaType: string,
  data: Buffer,
): ExtractedText {
  if (extractorId === undefined) return extractText(mediaType, data);
  const found = named(extractorId, mediaType);
  if ("reason" in found) return { status: "not_extracted", reason: found.reason };
  return runSync(found.extractor, data);
}
