/**
 * The safe half of drawing LaTeX: KaTeX's MathML output, parsed by the browser, is copied into a tree that holds
 * only whitelisted MathML elements and attributes. Nothing else survives (no `style`, no `on*`, no `href`, no
 * script), so the tree can become React elements without ever putting a string into the page as markup.
 */

/** The part of a DOM node this function reads, so it runs on a parsed document and on a test double alike. */
export interface MathSource {
  nodeType: number;
  localName?: string;
  textContent?: string | null;
  attributes?: ArrayLike<{ name: string; value: string }>;
  childNodes?: ArrayLike<MathSource>;
}

export interface MathTree {
  tag: string;
  attrs: Record<string, string>;
  children: (MathTree | string)[];
}

const ELEMENTS = new Set([
  "math",
  "semantics",
  "mrow",
  "mi",
  "mn",
  "mo",
  "msup",
  "msub",
  "msubsup",
  "mfrac",
  "msqrt",
  "mroot",
  "mtext",
  "mspace",
  "mover",
  "munder",
  "munderover",
  "mtable",
  "mtr",
  "mtd",
  "mstyle",
  "mpadded",
  "menclose",
  "mphantom",
  "mmultiscripts",
  "mprescripts",
  "none",
]);

const ATTRIBUTES = new Set([
  "display",
  "displaystyle",
  "scriptlevel",
  "mathvariant",
  "stretchy",
  "fence",
  "separator",
  "symmetric",
  "lspace",
  "rspace",
  "accent",
  "accentunder",
  "linethickness",
  "columnalign",
  "rowalign",
  "columnspacing",
  "rowspacing",
  "columnlines",
  "rowlines",
  "width",
  "height",
  "depth",
  "voffset",
  "notation",
  "minsize",
  "maxsize",
  "largeop",
  "movablelimits",
  "mathsize",
  "rowspan",
  "columnspan",
  "form",
  "xmlns",
]);

/** Where the letters of a style begin in Unicode: capitals, small letters, digits, and the Greek capitals and small letters. */
const STYLES: Readonly<Record<string, readonly (number | undefined)[]>> = {
  bold: [0x1d400, 0x1d41a, 0x1d7ce, 0x1d6a8, 0x1d6c2],
  "bold-italic": [0x1d468, 0x1d482, 0x1d7ce, 0x1d71c, 0x1d736],
  "sans-serif": [0x1d5a0, 0x1d5ba, 0x1d7e2],
  "bold-sans-serif": [0x1d5d4, 0x1d5ee, 0x1d7ec, 0x1d756, 0x1d770],
  "sans-serif-italic": [0x1d608, 0x1d622],
  monospace: [0x1d670, 0x1d68a, 0x1d7f6],
};
/**
 * The letters of a style as the characters Unicode has for them. Browsers draw only `mathvariant="normal"` (MathML Core): a bold
 * vector would be drawn as the scalar of the same letter.
 */
function inStyle(text: string, style: string | undefined): string {
  const [capital, small, digit, greekCapital, greekSmall] = STYLES[style ?? ""] ?? [];
  if (capital === undefined || small === undefined) return text;
  return [...text]
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      const from = (start: number, base: number | undefined) =>
        base === undefined ? char : String.fromCodePoint(base + code - start);
      if (code >= 0x41 && code <= 0x5a) return from(0x41, capital);
      if (code >= 0x61 && code <= 0x7a) return from(0x61, small);
      if (code >= 0x30 && code <= 0x39) return from(0x30, digit);
      if (code >= 0x391 && code <= 0x3a9) return from(0x391, greekCapital);
      if (code >= 0x3b1 && code <= 0x3c9) return from(0x3b1, greekSmall);
      return char;
    })
    .join("");
}

const TEXT = 3;
const ELEMENT = 1;

/** The tree for a `<math>` element, or undefined when `node` is not one (or holds nothing drawable). */
export function mathToTree(node: MathSource): MathTree | undefined {
  if (node.nodeType !== ELEMENT || node.localName !== "math") return undefined;
  return convert(node);
}

function convert(node: MathSource): MathTree | undefined {
  const tag = node.localName;
  if (tag === undefined || !ELEMENTS.has(tag)) return undefined;
  const attrs: Record<string, string> = {};
  for (const a of Array.from(node.attributes ?? [])) {
    const name = a.name.toLowerCase();
    if (ATTRIBUTES.has(name) && name !== "xmlns") attrs[name] = a.value;
  }
  const children: (MathTree | string)[] = [];
  for (const child of Array.from(node.childNodes ?? [])) {
    if (child.nodeType === TEXT) {
      if (child.textContent) children.push(inStyle(child.textContent, attrs.mathvariant));
    } else if (child.nodeType === ELEMENT) {
      // The TeX source KaTeX keeps beside the rendering is not drawn.
      if (child.localName === "annotation") continue;
      const converted = convert(child);
      if (converted !== undefined) children.push(converted);
    }
  }
  return { tag, attrs, children };
}

/** LaTeX as a `text/latex` output carries it: the delimiters removed, and whether it asks for display mode. */
export function latexSource(text: string): { src: string; display: boolean } {
  const t = text.trim();
  const display = t.startsWith("$$") || t.startsWith("\\[");
  let src = t;
  if (t.startsWith("$$") && t.endsWith("$$") && t.length >= 4) src = t.slice(2, -2);
  else if (t.startsWith("\\[") && t.endsWith("\\]")) src = t.slice(2, -2);
  else if (t.startsWith("\\(") && t.endsWith("\\)")) src = t.slice(2, -2);
  else if (t.startsWith("$") && t.endsWith("$") && t.length >= 2) src = t.slice(1, -1);
  return { src: src.trim(), display };
}
