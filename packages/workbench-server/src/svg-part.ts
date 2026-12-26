/**
 * A drawing of the project made safe to be a part of another one (ADR-0088). An SVG can carry scripts, links to other places, fonts
 * to fetch and pieces of a web page. What comes out has none of them: only the elements and the attributes that draw are written
 * again, and every link is to something inside the drawing itself or to a picture that is in it. Nothing is ever fetched or expanded.
 *
 * The names in it get a prefix, so that two drawings in one figure do not take each other's, and its styles reach only it.
 * The size of its letters is read on the way, because it is the one thing of a drawing that a journal asks about.
 */
import { decodeText } from "@kinquiria/formats";
import { refusal } from "./errors.js";

/** The most a drawing may have. */
export const SVG_LIMITS = { bytes: 10 * 1024 * 1024, elements: 200_000, depth: 256 } as const;

export interface SvgPart {
  /** What it draws, for inside an `<svg>` that has this `viewBox`. */
  readonly inside: string;
  readonly viewBox: readonly [x: number, y: number, width: number, height: number];
  /** The smallest and the largest letter, in units of the `viewBox`; absent when no text can be read. */
  readonly text?: { readonly smallest: number; readonly largest: number };
  /** Some of it is a piece of a web page, and was left out. */
  readonly leftOut: boolean;
}

const DRAWS = new Set(
  (
    "svg g defs symbol use path rect circle ellipse line polyline polygon text tspan textPath clipPath mask pattern marker " +
    "linearGradient radialGradient stop filter image style feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix " +
    "feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge " +
    "feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence"
  ).split(" "),
);
/** Drawn as a group: what they do beside that is not for paper. */
const AS_GROUP = new Set(["a", "switch"]);
/** A drawing without these is not the same drawing. */
const MISSED = new Set(["foreignObject"]);
/** They hold text that is drawn. */
const TEXTS = new Set(["text", "tspan", "textPath"]);
const ATTRIBUTE = /^[A-Za-z_][\w.-]*$/;
const NOT_DRAWN =
  /^(on|aria-|data-|xmlns$|role$|tabindex$|src$|target$|download$|systemLanguage$|requiredF|requiredE)/i;
const PICTURE = /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

const ENTITIES: Readonly<Record<string, string>> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};
/** The five names of XML and the numbers; a name that the file defines is never expanded. */
const decoded = (text: string): string =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (_, hex, number, name) => {
    if (name !== undefined) return ENTITIES[name] ?? "";
    const code = hex === undefined ? Number(number) : Number.parseInt(hex, 16);
    const allowed = code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0x10ffff);
    return allowed && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
  });
// biome-ignore lint/suspicious/noControlCharactersInRegex: XML does not take them
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
export const xmlText = (text: string): string =>
  text.replace(CONTROL, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const xmlValue = (text: string): string =>
  xmlText(text)
    .replace(/"/g, "&quot;")
    .replace(/[\n\r\t]/g, (sign) => `&#${sign.charCodeAt(0)};`);

type Tokens =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "close"; readonly name: string }
  | {
      readonly kind: "open";
      readonly name: string;
      readonly attributes: readonly (readonly [string, string])[];
      readonly empty: boolean;
    };

const notReadable = () => refusal("rejected", "The drawing cannot be read.");
const tooLarge = () => refusal("rejected", "The drawing is too large.");

/** The tags and the text of an XML file, in order. Comments, instructions and the document type say nothing here. */
function* tokensOf(xml: string): Generator<Tokens> {
  let at = 0;
  const skip = (end: string, from: number) => {
    const found = xml.indexOf(end, from);
    if (found < 0) throw notReadable();
    at = found + end.length;
    return found;
  };
  const attribute = /\s*([^\s=<>/"']+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  while (at < xml.length) {
    const open = xml.indexOf("<", at);
    if (open < 0) {
      yield { kind: "text", text: decoded(xml.slice(at)) };
      return;
    }
    if (open > at) yield { kind: "text", text: decoded(xml.slice(at, open)) };
    if (xml.startsWith("<!--", open)) skip("-->", open + 4);
    else if (xml.startsWith("<![CDATA[", open)) {
      const end = skip("]]>", open + 9);
      yield { kind: "text", text: xml.slice(open + 9, end) };
    } else if (xml.startsWith("<?", open)) skip("?>", open + 2);
    else if (xml.startsWith("<!", open)) {
      // A document type can hold definitions between brackets, with ">" in them.
      const [bracket, end] = [xml.indexOf("[", open), xml.indexOf(">", open)];
      if (bracket >= 0 && bracket < end) skip("]", bracket);
      skip(">", bracket >= 0 && bracket < end ? at : open);
    } else if (xml.startsWith("</", open)) {
      const end = skip(">", open);
      yield { kind: "close", name: xml.slice(open + 2, end).trim() };
    } else {
      const name = /[^\s/>]+/y;
      name.lastIndex = open + 1;
      const tag = name.exec(xml)?.[0];
      if (tag === undefined) throw notReadable();
      const attributes: [string, string][] = [];
      at = name.lastIndex;
      for (;;) {
        attribute.lastIndex = at;
        const one = attribute.exec(xml);
        if (one === null) break;
        attributes.push([one[1] as string, decoded(one[2] ?? one[3] ?? "")]);
        at = attribute.lastIndex;
      }
      const rest = /\s*(\/?)>/y;
      rest.lastIndex = at;
      const end = rest.exec(xml);
      if (end === null) throw notReadable();
      at = rest.lastIndex;
      yield { kind: "open", name: tag, attributes, empty: end[1] === "/" };
    }
  }
}

/** A value that names nothing outside the drawing, with the names in it as this drawing calls them; nothing when it does. */
function safeValue(value: string, prefix: string): string | undefined {
  if (/\\|@import|expression\s*\(|javascript:|image-set|-moz-binding/i.test(value))
    return undefined;
  let outside = false;
  const own = value.replace(
    /url\(\s*(['"]?)(.*?)\1\s*\)/gis,
    (_, _quote: string, target: string) => {
      if (!/^#[^\s'"()]+$/.test(target)) outside = true;
      return `url(#${prefix}${target.slice(1)})`;
    },
  );
  // What is left with "url" in it is not one that was read.
  return outside || /url\s*\(/i.test(own.replace(/url\(#[^\s'"()]+\)/g, "")) ? undefined : own;
}

interface Rule {
  readonly selectors: readonly string[];
  readonly size: string | undefined;
}
const DECLARED = /^\s*([\w-]+)\s*:\s*([\s\S]+?)\s*$/;
const declarationsOf = (text: string): [string, string][] =>
  text.split(";").flatMap((one) => {
    const [, name, value] = DECLARED.exec(one) ?? [];
    return name === undefined || value === undefined ? [] : [[name.toLowerCase(), value]];
  });
/** The size of the letters that some declarations give. */
const sizeIn = (declarations: readonly (readonly [string, string])[]): string | undefined => {
  let size: string | undefined;
  for (const [name, value] of declarations)
    if (name === "font-size") size = value;
    else if (name === "font")
      size = /(?:^|\s)([\d.]+(?:px|pt|pc|mm|cm|in|em|rem|ex|%))(?=[\s/])/i.exec(value)?.[1] ?? size;
  return size?.replace(/\s*!important$/i, "");
};

/** The styles of a drawing for its own part of the figure only, without rules that load or answer to the screen. */
function scopedStyles(css: string, prefix: string, scope: string): { css: string; rules: Rule[] } {
  const rules: Rule[] = [];
  const out: string[] = [];
  let rest = css.replace(/\/\*[\s\S]*?(\*\/|$)/g, " ").replace(/<!--|-->/g, " ");
  while (rest.trim() !== "") {
    const [open, semicolon] = [rest.indexOf("{"), rest.indexOf(";")];
    if (/^\s*@/.test(rest)) {
      if (semicolon >= 0 && (open < 0 || semicolon < open)) {
        rest = rest.slice(semicolon + 1);
        continue;
      }
      if (open < 0) break;
      let depth = 0;
      let end = open;
      for (; end < rest.length; end++) {
        if (rest[end] === "{") depth++;
        else if (rest[end] === "}" && --depth === 0) break;
      }
      rest = rest.slice(end + 1);
      continue;
    }
    if (open < 0) break;
    const close = rest.indexOf("}", open);
    const [head, body] = [
      rest.slice(0, open),
      rest.slice(open + 1, close < 0 ? rest.length : close),
    ];
    rest = close < 0 ? "" : rest.slice(close + 1);
    const selectors = head
      .split(",")
      .map((one) => one.trim())
      .filter((one) => /^[\w\s.#*>+~:()[\]="'-]+$/.test(one));
    const declarations = declarationsOf(body).flatMap(([name, value]) => {
      const safe = safeValue(value, prefix);
      return safe === undefined || /[<>{}]/.test(safe) ? [] : [[name, safe] as const];
    });
    if (selectors.length === 0 || declarations.length === 0) continue;
    rules.push({ selectors, size: sizeIn(declarations) });
    const own = selectors.map((one) => {
      const named = one.replace(/#([\w-]+)/g, `#${prefix}$1`);
      const root = /^(?:svg|:root)(?=$|[\s>])/.exec(named)?.[0];
      return root === undefined ? `#${scope} ${named}` : `#${scope}${named.slice(root.length)}`;
    });
    out.push(
      `${own.join(",")}{${declarations.map(([name, value]) => `${name}:${value}`).join(";")}}`,
    );
  }
  return { css: out.join("\n"), rules };
}

/** Units of a drawing in its own: a point is 4/3 of one. */
const UNITS: Readonly<Record<string, number>> = {
  "": 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  mm: 96 / 25.4,
  cm: 96 / 2.54,
  in: 96,
};
const WORDS: Readonly<Record<string, number>> = {
  "xx-small": 9,
  "x-small": 10,
  small: 13,
  medium: 16,
  large: 18,
  "x-large": 24,
  "xx-large": 32,
};
function lengthOf(text: string | undefined, of: number): number | undefined {
  const [, number, unit = ""] =
    /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(text ?? "") ?? [];
  if (number === undefined) return WORDS[text?.trim().toLowerCase() ?? ""];
  const each =
    { em: of, rem: 16, ex: of / 2, "%": of / 100 }[unit.toLowerCase()] ?? UNITS[unit.toLowerCase()];
  return each === undefined ? undefined : Number(number) * each;
}

/** How many times larger a transform makes what it holds. */
export function scaleOf(transform: string): number {
  let scale = 1;
  for (const [, name, inside] of transform.matchAll(/(matrix|scale)\s*\(([^)]*)\)/g)) {
    const n = (inside ?? "")
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (n.some((one) => !Number.isFinite(one))) continue;
    if (name === "scale") scale *= Math.sqrt(Math.abs((n[0] ?? 1) * (n[1] ?? n[0] ?? 1)));
    else if (n.length === 6)
      scale *= Math.sqrt(
        Math.abs((n[0] as number) * (n[3] as number) - (n[1] as number) * (n[2] as number)),
      );
  }
  return scale;
}

const boxOf = (text: string | undefined): [number, number, number, number] | undefined => {
  const n = (text ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return n.length === 4 && n.every(Number.isFinite) && (n[2] as number) > 0 && (n[3] as number) > 0
    ? (n as [number, number, number, number])
    : undefined;
};

/** Whether the last part of a selector is this element, as far as its name, its class and its id say. */
function names(
  selector: string,
  element: string,
  attributes: ReadonlyMap<string, string>,
): boolean {
  const last = selector.split(/[\s>+~]+/).at(-1) ?? "";
  if (/[:[]/.test(last)) return false;
  const [, tag = "", more = ""] = /^([\w-]*|\*)((?:[.#][\w-]+)*)$/.exec(last) ?? [];
  if (tag === "" && more === "") return false;
  const classes = (attributes.get("class") ?? "").split(/\s+/);
  return (
    (tag === "" || tag === "*" || tag === element) &&
    (more.match(/[.#][\w-]+/g) ?? []).every((one) =>
      one.startsWith(".") ? classes.includes(one.slice(1)) : attributes.get("id") === one.slice(1),
    )
  );
}

interface Open {
  /** What closes it in what is written; empty when it is left out. */
  readonly name: string;
  readonly tag: string;
  readonly scale: number;
  readonly size: number;
}

/** The drawing `bytes` hold; a refusal when it cannot be a part of a figure. `prefix`: for the names in it; unique in the figure. */
export function svgPart(bytes: Uint8Array, prefix: string): SvgPart {
  if (bytes.byteLength > SVG_LIMITS.bytes) throw tooLarge();
  const xml = decodeText(bytes, false)?.text;
  if (xml === undefined) throw notReadable();
  const scope = `${prefix}all`;
  // The styles are read first: they may be written after what they are for.
  const rules: Rule[] = [];
  let inStyle = false;
  let css = "";
  for (const token of tokensOf(xml)) {
    if (token.kind === "open") {
      const styles = token.name.replace(/^svg:/, "") === "style" && !token.empty;
      if (styles) css = "";
      inStyle = styles;
    } else if (token.kind === "text") css += inStyle ? token.text : "";
    else if (inStyle) {
      rules.push(...scopedStyles(css, prefix, scope).rules);
      inStyle = false;
    }
  }

  const out: string[] = [];
  const open: Open[] = [];
  /** How deep in something that is left out. */
  let skipped = 0;
  let elements = 0;
  let leftOut = false;
  let viewBox: SvgPart["viewBox"] | undefined;
  let smallest = Number.POSITIVE_INFINITY;
  let largest = 0;
  let style: string | undefined;

  for (const token of tokensOf(xml)) {
    if (token.kind === "text") {
      if (skipped > 0) continue;
      const last = open.at(-1);
      if (style !== undefined) style += token.text;
      else if (last !== undefined && TEXTS.has(last.tag)) {
        out.push(xmlText(token.text));
        const size = last.size * last.scale;
        if (token.text.trim() !== "" && size > 0) {
          smallest = Math.min(smallest, size);
          largest = Math.max(largest, size);
        }
      }
      continue;
    }
    if (token.kind === "close") {
      if (skipped > 0) {
        skipped--;
        continue;
      }
      const last = open.pop();
      if (last === undefined) throw notReadable();
      if (style !== undefined) {
        out.push(xmlText(scopedStyles(style, prefix, scope).css));
        style = undefined;
      }
      if (last.name !== "") out.push(`</${last.name}>`);
      if (open.length === 0) break;
      continue;
    }

    if (++elements > SVG_LIMITS.elements) throw tooLarge();
    const tag = token.name.replace(/^svg:/, "");
    const attributes = new Map(token.attributes);
    if (open.length === 0) {
      if (tag !== "svg") throw notReadable();
      const [width, height] = [
        lengthOf(attributes.get("width")?.replace(/^.*%$/, ""), 16),
        lengthOf(attributes.get("height")?.replace(/^.*%$/, ""), 16),
      ];
      viewBox =
        boxOf(attributes.get("viewBox")) ??
        (width !== undefined && height !== undefined && width > 0 && height > 0
          ? [0, 0, width, height]
          : undefined);
      if (viewBox === undefined) throw refusal("rejected", "The drawing does not say its size.");
    }
    if (open.length > SVG_LIMITS.depth) throw tooLarge();
    if (skipped > 0 || !(DRAWS.has(tag) || AS_GROUP.has(tag))) {
      leftOut ||= skipped === 0 && MISSED.has(tag);
      if (!token.empty) skipped++;
      continue;
    }

    const above = open.at(-1);
    const own = token.attributes.flatMap(([name, value]): [string, string][] => {
      const plain = name === "xlink:href" || name === "href" ? "href" : name;
      if (plain === "href") {
        if (/^#[^\s'"()]+$/.test(value)) return [["xlink:href", `#${prefix}${value.slice(1)}`]];
        return tag === "image" && PICTURE.test(value)
          ? [["xlink:href", value.replace(/\s+/g, "")]]
          : [];
      }
      if (name === "xml:space") return [[name, value === "preserve" ? "preserve" : "default"]];
      if (!ATTRIBUTE.test(name) || NOT_DRAWN.test(name)) return [];
      if (name === "id") return [["id", `${prefix}${value}`]];
      if (name === "style") {
        const kept = declarationsOf(value).flatMap(([key, one]) => {
          const safe = safeValue(one, prefix);
          return safe === undefined ? [] : [`${key}:${safe}`];
        });
        return kept.length === 0 ? [] : [["style", kept.join(";")]];
      }
      const safe = safeValue(value, prefix);
      return safe === undefined ? [] : [[name, safe]];
    });

    const parent = above?.size ?? 16;
    let size = lengthOf(attributes.get("font-size"), parent) ?? parent;
    for (const rule of rules)
      if (rule.size !== undefined && rule.selectors.some((one) => names(one, tag, attributes)))
        size = lengthOf(rule.size, parent) ?? size;
    size = lengthOf(sizeIn(declarationsOf(attributes.get("style") ?? "")), parent) ?? size;
    let scale = (above?.scale ?? 1) * scaleOf(attributes.get("transform") ?? "");
    const inner =
      above === undefined || tag !== "svg" ? undefined : boxOf(attributes.get("viewBox"));
    const wide = lengthOf(attributes.get("width"), 16);
    const high = lengthOf(attributes.get("height"), 16);
    if (inner && wide && high) scale *= Math.min(wide / inner[2], high / inner[3]);

    const name = above === undefined || AS_GROUP.has(tag) ? "g" : tag;
    const written =
      above === undefined
        ? // The outermost one gives its look, and its place is given by the figure.
          own.filter(
            ([key]) =>
              ![
                "id",
                "x",
                "y",
                "width",
                "height",
                "viewBox",
                "preserveAspectRatio",
                "version",
                "baseProfile",
                "overflow",
              ].includes(key),
          )
        : own;
    const start = `<${name}${above === undefined ? ` id="${scope}"` : ""}${written.map(([key, value]) => ` ${key}="${xmlValue(value)}"`).join("")}`;
    out.push(token.empty ? `${start}/>` : `${start}>`);
    if (token.empty) {
      if (above === undefined) break;
      continue;
    }
    open.push({ name, tag, scale, size });
    if (tag === "style") style = "";
  }
  if (viewBox === undefined || open.length > 0 || skipped > 0) throw notReadable();
  return {
    inside: out.join(""),
    viewBox,
    leftOut,
    ...(largest > 0 && { text: { smallest, largest } }),
  };
}
