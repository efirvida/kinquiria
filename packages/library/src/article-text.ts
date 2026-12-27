/**
 * The text of a scientific article that is marked up: the XML of publishers (JATS, Elsevier) and the parts of an HTML page
 * that lose their meaning when the marks are just taken away. An exponent, a fraction and the cells of a table are told
 * apart by their marks alone: without them "10<sup>7</sup>" is 107 and two cells "1.2" and "3.4" are "1.23.4".
 */

export interface XmlElement {
  readonly name: string;
  readonly children: (XmlElement | string)[];
}

export interface ArticleBlock {
  readonly kind: "title" | "abstract" | "heading" | "paragraph" | "table" | "figure" | "formula";
  readonly section: string;
  readonly text: string;
}

const squeeze = (raw: string): string => raw.replace(/[\s ]+/g, " ").trim();
const isElement = (child: XmlElement | string): child is XmlElement => typeof child !== "string";
export const elements = (node: XmlElement): XmlElement[] => node.children.filter(isElement);

/** Raised for the look, and part of the word: "25th", "1er", "®". */
const NOT_POWER = /^(st|nd|rd|th|er|ère|e|o|[^\p{L}\p{N}]*)$/iu;
/** What is raised, written on the line: `^7`, `^(a + 1)`. */
export function raised(text: string): string {
  const said = squeeze(text);
  if (NOT_POWER.test(said)) return said;
  return /[\s/]/.test(said) ? `^(${said})` : `^${said}`;
}
/** Nothing is raised over nothing: the mark of an affiliation, or of a note, that begins a text. */
const clean = (text: string): string => squeeze(text).replace(/(^|\s)\^/g, "$1");

/** One value, that needs no brackets when it goes above, below or beside another. */
const SINGLE = /^[−+-]?[\p{L}\p{N}.,′'∞]+$/u;
const grouped = (text: string): string => (SINGLE.test(text) || text === "" ? text : `(${text})`);

/** A formula in MathML on one line: `σ = K/r^2`. */
function mathText(node: XmlElement | string): string {
  if (!isElement(node)) return node.replace(/\s+/g, " ");
  const name = node.name.replace(/^\w+:/, "");
  if (name === "annotation" || name === "annotation-xml") return "";
  const parts = elements(node);
  const at = (index: number): string => {
    const part = parts[index];
    return part === undefined ? "" : squeeze(mathText(part));
  };
  const above = (text: string) => (text === "" ? "" : `^${grouped(text)}`);
  const below = (text: string) => (text === "" ? "" : `_${grouped(text)}`);
  switch (name) {
    case "msup":
      return `${at(0)}${above(at(1))}`;
    case "msub":
    case "munder":
      return `${at(0)}${below(at(1))}`;
    case "msubsup":
    case "munderover":
      return `${at(0)}${below(at(1))}${above(at(2))}`;
    // A bar or an arrow over a letter.
    case "mover":
      return at(0);
    case "mfrac":
      return `${grouped(at(0))}/${grouped(at(1))}`;
    case "msqrt":
      return `√(${squeeze(node.children.map(mathText).join(""))})`;
    case "mroot":
      return `${grouped(at(0))}^(1/${at(1)})`;
    case "mo": {
      const sign = squeeze(node.children.map(mathText).join(""));
      return /^[=<>≤≥≈≃∼≡≠∝→±×+−]$/u.test(sign) ? ` ${sign} ` : sign;
    }
    case "mtd":
    case "mtr":
      return `${node.children.map(mathText).join("")} `;
    default:
      return node.children.map(mathText).join("");
  }
}

/** The names that a kind of document gives to the parts of an article. */
interface Dialect {
  readonly section: ReadonlySet<string>;
  readonly heading: string;
  readonly paragraph: ReadonlySet<string>;
  readonly abstract: string;
  readonly table: ReadonlySet<string>;
  readonly figure: ReadonlySet<string>;
  readonly label: string;
  /** What goes with a table or a figure and says what it is. */
  readonly caption: string;
  readonly notes: ReadonlySet<string>;
  readonly row: ReadonlySet<string>;
  readonly cell: ReadonlySet<string>;
  readonly formula: ReadonlySet<string>;
  readonly raised: ReadonlySet<string>;
  /** A link to a reference or a note. */
  readonly link: ReadonlySet<string>;
  readonly references: string;
  readonly reference: string;
  /** A reference in words; the others have it in fields. */
  readonly written: ReadonlySet<string>;
  readonly drop: ReadonlySet<string>;
}

export const JATS_DIALECT: Dialect = {
  section: new Set(["sec", "app"]),
  heading: "title",
  paragraph: new Set(["p"]),
  abstract: "abstract",
  table: new Set(["table-wrap"]),
  figure: new Set(["fig"]),
  label: "label",
  caption: "caption",
  notes: new Set(["table-wrap-foot"]),
  row: new Set(["tr"]),
  cell: new Set(["td", "th"]),
  formula: new Set(["disp-formula"]),
  raised: new Set(["sup"]),
  link: new Set(["xref"]),
  references: "ref-list",
  reference: "ref",
  written: new Set(["mixed-citation"]),
  drop: new Set([
    "graphic",
    "inline-graphic",
    "media",
    "alt-text",
    "contrib-group",
    "aff",
    "author-notes",
    "fn",
    "fn-group",
    "object-id",
    "supplementary-material",
    "sub-article",
    "response",
  ]),
};
export const ELSEVIER_DIALECT: Dialect = {
  section: new Set(["ce:section"]),
  heading: "ce:section-title",
  paragraph: new Set(["ce:para", "ce:simple-para"]),
  abstract: "ce:abstract",
  table: new Set(["ce:table"]),
  figure: new Set(["ce:figure", "ce:fig"]),
  label: "ce:label",
  caption: "ce:caption",
  notes: new Set(["ce:legend", "ce:table-footnote"]),
  row: new Set(["row", "tr"]),
  cell: new Set(["entry", "td", "th"]),
  formula: new Set(["ce:display", "ce:formula", "ce:disp-formula", "ce:displayed-formula"]),
  raised: new Set(["ce:sup"]),
  link: new Set(["ce:cross-ref", "ce:cross-refs"]),
  references: "ce:bibliography",
  reference: "ce:bib-reference",
  written: new Set(["ce:source-text"]),
  drop: new Set([
    "xocs:references",
    "xocs:meta",
    "ce:graphic",
    "ce:link",
    "ce:alt-text",
    "ce:footnote",
    "ce:float-anchor",
    "ce:author-group",
    "ce:copyright",
  ]),
};
export const HTML_DIALECT: Dialect = {
  ...JATS_DIALECT,
  table: new Set(["table"]),
  figure: new Set(),
  notes: new Set(["tfoot"]),
  link: new Set(["a"]),
  references: "",
  drop: new Set(["script", "style", "svg", "img", "button"]),
};

const MATH = /^(\w+:)?math$/;
/** The formula in the TeX of a publisher, which comes with the whole preamble. */
const texFormula = (source: string): string =>
  squeeze(
    /\\begin\{document\}([\s\S]*?)\\end\{document\}/.exec(source)?.[1] ??
      (source.includes("\\documentclass") ? "" : source),
  ).replace(/^\$+|\$+$/g, "");

const textOf = (node: XmlElement | string): string =>
  isElement(node) ? node.children.map(textOf).join("") : node;
const find = (node: XmlElement, names: { has(name: string): boolean }): XmlElement[] =>
  elements(node).flatMap((child) => (names.has(child.name) ? [child] : find(child, names)));

/** The words of an element, without the tables and figures inside it. */
export function proseOf(node: XmlElement | string, dialect: Dialect, linked = false): string {
  if (!isElement(node)) return node;
  const { name } = node;
  if (dialect.drop.has(name) || dialect.table.has(name) || dialect.figure.has(name)) return "";
  if (MATH.test(name)) return ` ${squeeze(mathText(node))} `;
  if (name === "tex-math") return ` ${texFormula(textOf(node))} `;
  // The same formula in several forms: the one that says its structure.
  if (name === "alternatives") {
    const math = elements(node).find((child) => MATH.test(child.name));
    if (math !== undefined) return proseOf(math, dialect);
  }
  const link = linked || dialect.link.has(name);
  if (dialect.raised.has(name)) {
    const inside = squeeze(node.children.map((child) => proseOf(child, dialect)).join(""));
    // A number raised that leads to a reference is not a power.
    return (link || find(node, dialect.link).length > 0) && /^[\d\p{L}]/u.test(inside)
      ? `[${inside}]`
      : raised(inside);
  }
  return node.children.map((child) => proseOf(child, dialect, link)).join("");
}

/** What a table or a figure is called and what it says of itself. */
const captionOf = (node: XmlElement, dialect: Dialect): string =>
  elements(node)
    .filter(({ name }) => name === dialect.label || name === dialect.caption)
    // The title and the text of a caption are two elements that touch.
    .flatMap((part) => (elements(part).length === 0 ? [part] : [...part.children]))
    .map((part) => clean(proseOf(part, dialect)))
    .filter(Boolean)
    .join(" ");

/** Its caption, a line for each row with its cells between tabs, and its notes. */
export function tableText(node: XmlElement, dialect: Dialect = HTML_DIALECT): string {
  const rows = find(node, dialect.row).map((row) =>
    elements(row)
      .filter(({ name }) => dialect.cell.has(name))
      .map((cell) => clean(proseOf(cell, dialect)))
      .join("\t"),
  );
  const notes = find(node, dialect.notes)
    .filter((note) => find(note, dialect.row).length === 0)
    .map((note) => clean(proseOf(note, dialect)));
  return [captionOf(node, dialect), ...rows, ...notes]
    .filter((line) => line.trim() !== "")
    .join("\n");
}

/** One reference: as it is written, or its fields one after another. */
function referenceText(node: XmlElement, dialect: Dialect): string {
  const label = elements(node).find(({ name }) => name === dialect.label);
  const written = find(node, dialect.written)[0];
  const fields = (part: XmlElement | string): string[] =>
    isElement(part) ? part.children.flatMap(fields) : [squeeze(part)];
  const said =
    written === undefined
      ? elements(node)
          .filter((child) => child !== label)
          .flatMap(fields)
          .filter(Boolean)
          .join(" ")
      : clean(proseOf(written, dialect));
  const number = label === undefined ? "" : squeeze(textOf(label)).replace(/^\[|[\].]+$/g, "");
  return [number === "" ? "" : `[${number}]`, said].filter(Boolean).join(" ");
}

/** The parts of an article in the order it has them; the lists of references go last, under one name. */
export function articleBlocks(root: XmlElement, dialect: Dialect): ArticleBlock[] {
  const blocks: ArticleBlock[] = [];
  const references: ArticleBlock[] = [];
  const add = (kind: ArticleBlock["kind"], path: readonly string[], text: string) => {
    if (text !== "") blocks.push({ kind, section: path.filter(Boolean).join(" > "), text });
  };
  const isFloat = (name: string) => dialect.table.has(name) || dialect.figure.has(name);
  const float = (node: XmlElement, path: readonly string[]) => {
    if (dialect.table.has(node.name)) add("table", path, tableText(node, dialect));
    else add("figure", path, captionOf(node, dialect));
  };
  const walk = (node: XmlElement, path: readonly string[], abstract: boolean): void => {
    const { name } = node;
    if (dialect.drop.has(name)) return;
    if (name === dialect.references) {
      for (const one of find(node, new Set([dialect.reference]))) {
        const text = referenceText(one, dialect);
        if (text !== "") references.push({ kind: "paragraph", section: "References", text });
      }
    } else if (isFloat(name)) float(node, path);
    else if (dialect.formula.has(name)) add("formula", path, clean(proseOf(node, dialect)));
    else if (dialect.paragraph.has(name)) {
      add(
        abstract ? "abstract" : "paragraph",
        abstract ? ["Abstract"] : path,
        clean(proseOf(node, dialect)),
      );
      for (const inside of find(node, { has: isFloat })) float(inside, path);
    } else if (dialect.section.has(name)) {
      const heading = elements(node).find((child) => child.name === dialect.heading);
      const title = heading === undefined ? "" : clean(proseOf(heading, dialect));
      const inner = [...path, title];
      if (!abstract) add("heading", inner, title);
      for (const child of elements(node)) if (child !== heading) walk(child, inner, abstract);
    } else
      for (const child of elements(node)) walk(child, path, abstract || name === dialect.abstract);
  };
  walk(root, [], false);
  return references.length === 0
    ? blocks
    : [...blocks, { kind: "heading", section: "References", text: "References" }, ...references];
}
