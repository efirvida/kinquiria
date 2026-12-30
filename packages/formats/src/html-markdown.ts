/**
 * A note that another program wrote in HTML, as Markdown: what a reference manager keeps (Zotero: headings, lists, quotes,
 * links, tables, formulas). Words are never lost: a mark that is not known gives its text. A picture leaves its description,
 * and a script, a style or a comment leaves nothing.
 */

import { decodeEntities as plain } from "./entities.js";

interface Node {
  readonly name: string;
  readonly attributes: string;
  readonly children: (Node | string)[];
}
const EMPTY = new Set(["br", "hr", "img", "input", "meta", "link", "col", "wbr"]);
const SILENT = new Set(["script", "style", "head", "title"]);

/** The tree of the marks; one that is not closed ends with what has it. */
function treeOf(html: string): Node {
  const root: Node = { name: "", attributes: "", children: [] };
  const open = [root];
  const top = () => open.at(-1) ?? root;
  const pieces =
    /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</gi;
  for (const [piece, closes, given, attributes = ""] of html.matchAll(pieces)) {
    if (given === undefined) {
      if (!piece.startsWith("<!--")) top().children.push(plain(piece));
      continue;
    }
    const name = given.toLowerCase();
    if (closes) {
      const at = open.findLastIndex((node) => node.name === name);
      if (at > 0) open.length = at;
      continue;
    }
    const node: Node = { name, attributes, children: [] };
    top().children.push(node);
    if (!EMPTY.has(name) && !attributes.endsWith("/")) open.push(node);
  }
  return root;
}

const attribute = (node: Node, name: string): string => {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(
    node.attributes,
  );
  return plain(found?.[1] ?? found?.[2] ?? "").trim();
};
const textOf = (node: Node | string): string =>
  typeof node === "string"
    ? node
    : SILENT.has(node.name)
      ? ""
      : node.name === "br"
        ? "\n"
        : node.children.map(textOf).join("");

const BLOCKS = new Set(
  "p div h1 h2 h3 h4 h5 h6 ul ol li blockquote pre table hr section article header footer body html".split(
    " ",
  ),
);
/** Signs that Markdown would read as marks. */
const escaped = (text: string): string => text.replace(/[\\`*_[\]$]/g, "\\$&");
const around = (mark: string, text: string): string => {
  const [, before = "", words = "", after = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
  return words === "" ? text : `${before}${mark}${words}${mark}${after}`;
};

function inline(node: Node | string): string {
  if (typeof node === "string") return escaped(node.replace(/\s+/g, " "));
  if (SILENT.has(node.name)) return "";
  const words = () => node.children.map(inline).join("");
  // Zotero writes a formula with its own dollars.
  if (/\bmath\b/.test(attribute(node, "class"))) return textOf(node).trim();
  switch (node.name) {
    case "br":
      return "\\\n";
    case "strong":
    case "b":
      return around("**", words());
    case "em":
    case "i":
      return around("*", words());
    case "s":
    case "del":
    case "strike":
      return around("~~", words());
    case "code":
      return around("`", textOf(node));
    case "img":
      return escaped(attribute(node, "alt"));
    case "a": {
      const to = attribute(node, "href");
      const said = words();
      return /^(?:https?|mailto|zotero):/i.test(to) && said.trim() !== ""
        ? `[${said.trim()}](${to.replace(/[\s()]/g, (sign) => `%${sign.charCodeAt(0).toString(16).padStart(2, "0")}`)})`
        : said;
    }
    default:
      return words();
  }
}

const indented = (text: string, first: string, rest: string): string =>
  text
    .split("\n")
    .map((line, at) => (at === 0 ? first + line : line === "" ? "" : rest + line))
    .join("\n");

/** The words of a cell in one line: what is in blocks of its own is set apart by a space. */
const inCell = (cell: Node): string =>
  cell.children
    .map((child) =>
      typeof child !== "string" && BLOCKS.has(child.name) ? ` ${inCell(child)} ` : inline(child),
    )
    .join("")
    .replace(/\s*\\?\n\s*/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();

function table(node: Node): string {
  const rows: string[][] = [];
  const above: string[] = [];
  const walk = (one: Node) => {
    for (const child of one.children) {
      // Words that are in no row are over it: its caption, or what was written in the wrong place.
      if (typeof child === "string" || child.name === "caption") {
        const words = typeof child === "string" ? inline(child).trim() : inCell(child);
        if (words !== "") above.push(words);
      } else if (child.name === "tr")
        rows.push(
          child.children.flatMap((cell) =>
            typeof cell === "string" ? [] : [inCell(cell).replaceAll("|", "\\|")],
          ),
        );
      else walk(child);
    }
  };
  walk(node);
  const wide = Math.max(0, ...rows.map(({ length }) => length));
  if (wide === 0) return above.join("\n\n");
  const line = (cells: readonly string[]) =>
    `| ${Array.from({ length: wide }, (_, at) => cells[at] ?? "").join(" | ")} |`;
  const [head = [], ...body] = rows;
  const drawn = [line(head), line(Array(wide).fill("---")), ...body.map(line)].join("\n");
  return [...above, drawn].join("\n\n");
}

function list(node: Node): string {
  const items: Node[] = [];
  for (const child of node.children) {
    if (typeof child === "string" && child.trim() === "") continue;
    const last = items.at(-1);
    if (typeof child !== "string" && child.name === "li") items.push(child);
    // What is written between two points, as a list directly inside another, is of the one before.
    else if (last === undefined) items.push({ name: "li", attributes: "", children: [child] });
    else last.children.push(child);
  }
  return items
    .map((item, at) => {
      const mark = node.name === "ol" ? `${at + 1}. ` : "- ";
      return indented(blocks(item).join("\n"), mark, " ".repeat(mark.length));
    })
    .join("\n");
}

/** What a mark has, one piece for each block; the words between two blocks are a paragraph. */
function blocks(node: Node): string[] {
  const out: string[] = [];
  let words = "";
  const end = () => {
    const paragraph = words.replace(/^[ \n]+|(?:\\\n|\s)+$/g, "").replace(/\\\n /g, "\\\n");
    // A paragraph that begins as a title, a list or a quote would be one.
    if (paragraph !== "")
      out.push(
        paragraph.replace(/^(#{1,6} |[-+>] |\d+(?=[.)] ))/, (sign) =>
          /^\d/.test(sign) ? `${sign}\\` : `\\${sign}`,
        ),
      );
    words = "";
  };
  for (const child of node.children) {
    if (typeof child === "string" || !BLOCKS.has(child.name)) {
      words += inline(child);
      continue;
    }
    end();
    const { name } = child;
    if (/^h\d$/.test(name)) {
      const title = child.children
        .map(inline)
        .join("")
        .replace(/\s*\\?\n\s*/g, " ")
        .trim();
      if (title !== "") out.push(`${"#".repeat(Number(name[1]))} ${title}`);
    } else if (name === "ul" || name === "ol") out.push(list(child));
    else if (name === "blockquote")
      out.push(indented(blocks(child).join("\n\n"), "> ", "> ").replace(/^$/gm, ">"));
    else if (name === "table") out.push(table(child));
    else if (name === "hr") out.push("---");
    else if (name === "pre")
      out.push(
        /\bmath\b/.test(attribute(child, "class"))
          ? textOf(child).trim()
          : `\`\`\`\n${textOf(child).replace(/\n$/, "")}\n\`\`\``,
      );
    else out.push(...blocks(child));
  }
  end();
  return out.filter((block) => block !== "");
}

export const markdownOfHtml = (html: string): string => blocks(treeOf(html)).join("\n\n");
