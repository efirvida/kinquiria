import { type MarkSpec, type NodeSpec, Schema } from "prosemirror-model";
import { tableNodes } from "prosemirror-tables";

/** What a formula, a link by name and the rest of what is kept as it is written are, to draw each one. */
export type As = "math" | "wikilink" | "image" | "text";

const { table_header: head, ...cells } = tableNodes({
  tableGroup: "block",
  cellContent: "inline*",
  cellAttributes: {
    align: {
      default: null,
      getFromDOM: (dom) => dom.style.textAlign || null,
      setDOMAttr: (value, attrs) => {
        if (value) attrs.style = `text-align: ${value}`;
      },
    },
  },
});
/**
 * The lines left empty over a block that is inside another, as the file has them; nothing for one made on the page, which has what
 * its list has. A list right under its words is not the same text as one with a line between them.
 */
const over = { gap: { default: null } };
const loose = (dom: HTMLElement) => ({ spread: "loose" in dom.dataset });
/** The name a link was written with, of a page of this application. */
function refOf(said: string | undefined): unknown {
  try {
    return said === undefined ? null : JSON.parse(said);
  } catch {
    return null;
  }
}
const LEVELS = [1, 2, 3, 4, 5, 6] as const;

const nodes = {
  doc: { content: "block+" },
  paragraph: {
    content: "inline*",
    group: "block",
    parseDOM: [{ tag: "p" }],
    toDOM: () => ["p", 0],
  },
  // The page is under the `h1` of the application: its headings start one level lower.
  heading: {
    attrs: { level: { default: 1 } },
    content: "inline*",
    group: "block",
    defining: true,
    parseDOM: LEVELS.map((level) => ({
      tag: `h${level}`,
      getAttrs: (dom) => ({ level: Number(dom.dataset.level ?? level) }),
    })),
    toDOM: ({ attrs }) => [`h${Math.min(6, attrs.level + 1)}`, { "data-level": attrs.level }, 0],
  },
  blockquote: {
    attrs: over,
    content: "block+",
    group: "block",
    defining: true,
    parseDOM: [{ tag: "blockquote" }],
    toDOM: () => ["blockquote", 0],
  },
  bullet_list: {
    attrs: { ...over, spread: { default: false } },
    content: "list_item+",
    group: "block",
    parseDOM: [{ tag: "ul", getAttrs: loose }],
    toDOM: ({ attrs }) => ["ul", attrs.spread ? { "data-loose": "" } : {}, 0],
  },
  ordered_list: {
    attrs: { ...over, start: { default: 1 }, spread: { default: false } },
    content: "list_item+",
    group: "block",
    parseDOM: [
      {
        tag: "ol",
        getAttrs: (dom) => ({ ...loose(dom), start: Number(dom.getAttribute("start") ?? 1) || 1 }),
      },
    ],
    toDOM: ({ attrs }) => [
      "ol",
      {
        ...(attrs.start === 1 ? {} : { start: attrs.start }),
        ...(attrs.spread ? { "data-loose": "" } : {}),
      },
      0,
    ],
  },
  list_item: {
    attrs: { ...over, checked: { default: null }, spread: { default: false } },
    content: "paragraph block*",
    defining: true,
    parseDOM: [
      {
        tag: "li",
        getAttrs: (dom) => {
          // The pages of others have the box of a task among its words.
          const box = dom.querySelector<HTMLInputElement>(
            ":scope > input[type=checkbox], :scope > p:first-child > input[type=checkbox]",
          );
          const said = dom.dataset.checked;
          return {
            checked: said !== undefined ? said === "true" : box === null ? null : box.checked,
            spread: "loose" in dom.dataset,
          };
        },
      },
    ],
    toDOM: ({ attrs }) => [
      "li",
      {
        ...(attrs.checked === null ? {} : { "data-checked": String(attrs.checked) }),
        ...(attrs.spread ? { "data-loose": "" } : {}),
      },
      0,
    ],
  },
  code_block: {
    attrs: { ...over, lang: { default: null }, meta: { default: null } },
    content: "text*",
    marks: "",
    group: "block",
    code: true,
    defining: true,
    parseDOM: [
      {
        tag: "pre",
        preserveWhitespace: "full",
        getAttrs: (dom) => ({
          lang:
            dom.dataset.lang ??
            /(?:^|\s)lang(?:uage)?-([^\s"`]+)/.exec(
              dom.querySelector("code")?.className ?? "",
            )?.[1] ??
            null,
          meta: dom.dataset.meta ?? null,
        }),
      },
    ],
    toDOM: ({ attrs }) => [
      "pre",
      {
        ...(attrs.lang === null ? {} : { "data-lang": attrs.lang }),
        ...(attrs.meta === null ? {} : { "data-meta": attrs.meta }),
      },
      ["code", 0],
    ],
  },
  rule: { group: "block", parseDOM: [{ tag: "hr" }], toDOM: () => ["hr"] },
  /** What this page does not write: a formula of its own, HTML, a definition. It is drawn, and changed as text. */
  piece: {
    group: "block",
    atom: true,
    attrs: { source: {} },
    parseDOM: [
      { tag: "div[data-piece]", getAttrs: (dom) => ({ source: dom.dataset.piece ?? "" }) },
    ],
    toDOM: ({ attrs }) => ["div", { "data-piece": attrs.source }],
  },
  ...cells,
  table_header: {
    ...head,
    toDOM: ({ attrs }) => [
      "th",
      { scope: "col", ...(attrs.align ? { style: `text-align: ${attrs.align}` } : {}) },
      0,
    ],
  },
  text: { group: "inline" },
  hard_break: {
    inline: true,
    group: "inline",
    selectable: false,
    attrs: { source: { default: "\\\n" } },
    parseDOM: [{ tag: "br" }],
    toDOM: () => ["br"],
  },
  /** The end of a line inside a paragraph: a space on the page, and a new line in the file. */
  soft_break: {
    inline: true,
    group: "inline",
    selectable: false,
    parseDOM: [{ tag: "span[data-soft]" }],
    toDOM: () => ["span", { "data-soft": "" }, " "],
    leafText: () => " ",
  },
  /** A formula, an image or a link by name inside the words, as it is written. */
  inset: {
    inline: true,
    group: "inline",
    atom: true,
    attrs: { source: {}, as: { default: "text" } },
    parseDOM: [
      {
        tag: "span[data-inset]",
        getAttrs: (dom) => ({ source: dom.textContent ?? "", as: dom.dataset.inset ?? "text" }),
      },
    ],
    toDOM: ({ attrs }) => ["span", { "data-inset": attrs.as }, attrs.source],
    leafText: ({ attrs }) => attrs.source,
  },
} satisfies Record<string, NodeSpec>;

const marks = {
  link: {
    attrs: { href: {}, title: { default: null }, bare: { default: null }, ref: { default: null } },
    inclusive: false,
    parseDOM: [
      {
        tag: "a[href]",
        getAttrs: (dom) => ({
          href: dom.dataset.href ?? dom.getAttribute("href"),
          title: dom.getAttribute("title") || null,
          ref: refOf(dom.dataset.ref),
        }),
      },
    ],
    toDOM: ({ attrs }) => [
      "a",
      {
        href: attrs.href,
        title: attrs.title,
        ...(attrs.ref === null ? {} : { "data-ref": JSON.stringify(attrs.ref) }),
      },
      0,
    ],
  },
  // Some programs say it with a style, and wrap all that they copy in a `b` that is not bold.
  strong: {
    parseDOM: [
      { tag: "strong" },
      {
        tag: "b",
        getAttrs: (dom) => (/^(?:normal|400)$/.test(dom.style.fontWeight) ? false : null),
      },
      {
        style: "font-weight",
        getAttrs: (value) => (/^(?:bold(?:er)?|[6-9]\d\d)$/.test(value) ? null : false),
      },
    ],
    toDOM: () => ["strong", 0],
  },
  em: {
    parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }],
    toDOM: () => ["em", 0],
  },
  strike: {
    parseDOM: [
      { tag: "del" },
      { tag: "s" },
      { style: "text-decoration=line-through" },
      { style: "text-decoration-line=line-through" },
    ],
    toDOM: () => ["del", 0],
  },
  code: { code: true, parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
} satisfies Record<string, MarkSpec>;

export const pageSchema = new Schema({ nodes, marks });
