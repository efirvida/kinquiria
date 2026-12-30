import type { BlockContent, ListItem, PhrasingContent, TableCell } from "mdast";
import { gfmToMarkdown } from "mdast-util-gfm";
import { mathToMarkdown } from "mdast-util-math";
import { type Options, toMarkdown } from "mdast-util-to-markdown";
import { Fragment, type Mark, type Node } from "prosemirror-model";
import { type Names, readAgain } from "./read.ts";
import { sameEnds } from "./same-ends.ts";

/** How a person writes what Markdown can write in several ways. */
export type Manner = Pick<
  Options,
  | "bullet"
  | "bulletOrdered"
  | "emphasis"
  | "strong"
  | "fence"
  | "fences"
  | "rule"
  | "setext"
  | "incrementListMarker"
  | "listItemIndent"
>;

/** The empty lines over a block, when the file or the page says them (`gap` of the schema). */
const GAPS = new WeakMap<object, number>();
const held = <T extends object>(made: T, { attrs }: Node): T => {
  if (typeof attrs.gap === "number") GAPS.set(made, attrs.gap);
  return made;
};

/** What goes in the file as it is. It is not `html`, which is never written at the start of a line. */
const asIs = (value: string) => ({ type: "asIs", value }) as unknown as PhrasingContent;
const first = (text: string, pattern: RegExp) => pattern.exec(text)?.[1];

const USUAL: Manner = {
  bullet: "-",
  rule: "-",
  emphasis: "*",
  strong: "*",
  listItemIndent: "one",
  fences: true,
};
/** The manner a text is written in, from its first sign of each kind; `before` is what is known when it has none. */
export function mannerOf(text: string, before: Manner = USUAL): Manner {
  const bullet = first(text, /^[ \t>]*([-*+])[ \t]+\S/m);
  const numbers = [...text.matchAll(/^[ \t>]*(\d+)[.)][ \t]/gm)].map(([, number]) => number);
  const after = first(text, /^[ \t>]*\d+([.)])[ \t]/m);
  const emphasis = first(text, /(?:^|[^\w*_\\])([*_])(?![\s*_])/m);
  const strong = first(text, /(?:^|[^\w*_\\])([*_])\1(?!\s)/m);
  const fence = first(text, /^[ \t>]*(`|~)\1\1/m);
  const rule = first(text, /^ {0,3}([-*_])(?: ?\1){2,}[ \t]*$/m);
  const wide = /^[ \t>]*(?:[-*+] {3}|\d+[.)] {2,})\S/m.test(text);
  return {
    ...before,
    ...(bullet === undefined ? {} : { bullet: bullet as "-" }),
    ...(after === undefined ? {} : { bulletOrdered: after as "." }),
    ...(numbers.length < 2 ? {} : { incrementListMarker: numbers[0] !== numbers[1] }),
    ...(emphasis === undefined ? {} : { emphasis: emphasis as "*" }),
    ...(strong === undefined ? {} : { strong: strong as "*" }),
    ...(fence === undefined ? {} : { fence: fence as "`" }),
    ...(rule === undefined ? {} : { rule: rule as "-" }),
    ...(bullet === undefined && after === undefined
      ? {}
      : { listItemIndent: wide ? "tab" : "one" }),
    ...(/^.+\n {0,3}(?:=+|-+)[ \t]*$/.test(text) ? { setext: true } : { setext: false }),
    fences: !/^ {4}|^\t/.test(text),
  };
}

const WRITTEN = { strong: "strong", em: "emphasis", strike: "delete" } as const;

/** The spaces at the ends of what is stressed go out of it: `**so **` would not be read as stressed. */
function stressed(type: "strong" | "emphasis" | "delete", children: PhrasingContent[]) {
  const inside = [...children];
  const [head, last] = [inside[0], inside.at(-1)];
  let before = "";
  let after = "";
  if (head?.type === "text") {
    before = /^\s*/.exec(head.value)?.[0] ?? "";
    inside[0] = { type: "text", value: head.value.slice(before.length) };
  }
  if (last?.type === "text") {
    const now = inside.at(-1) as { type: "text"; value: string };
    after = /\s*$/.exec(now.value)?.[0] ?? "";
    inside[inside.length - 1] = {
      type: "text",
      value: now.value.slice(0, now.value.length - after.length),
    };
  }
  const left = inside.filter((one) => one.type !== "text" || one.value !== "");
  const space = (value: string): PhrasingContent[] =>
    value === "" ? [] : [{ type: "text", value }];
  return [
    ...space(before),
    ...(left.length === 0 ? [] : [{ type, children: left } as PhrasingContent]),
    ...space(after),
  ];
}

/** Words that follow one another are one text, or the signs at their edges would be escaped. */
const joined = (parts: readonly PhrasingContent[]): PhrasingContent[] =>
  parts.reduce<PhrasingContent[]>((made, one) => {
    const last = made.at(-1);
    if (last?.type === "text" && one.type === "text")
      made[made.length - 1] = { type: "text", value: last.value + one.value };
    else made.push(one);
    return made;
  }, []);

/** Where the words with a mark end, from a place that has it. */
function endOf(mark: Mark, from: readonly Node[], at: number): number {
  let end = at + 1;
  while (end < from.length && mark.isInSet((from[end] as Node).marks)) end++;
  return end;
}

/** The mark that goes round the others at a place: the one over more words, and a link inside the rest. */
function outermost(from: readonly Node[], at: number, done: readonly Mark[]): Mark | undefined {
  let widest: { readonly mark: Mark; readonly end: number } | undefined;
  for (const mark of (from[at] as Node).marks) {
    if (mark.type.name === "code" || mark.isInSet(done)) continue;
    const end = endOf(mark, from, at);
    if (
      widest === undefined ||
      end > widest.end ||
      (end === widest.end && widest.mark.type.name === "link")
    )
      widest = { mark, end };
  }
  return widest?.mark;
}

function phrasing(from: readonly Node[], done: readonly Mark[]): PhrasingContent[] {
  const made: PhrasingContent[] = [];
  for (let at = 0; at < from.length; ) {
    const node = from[at] as Node;
    const mark = outermost(from, at, done);
    if (mark === undefined) {
      at++;
      if (node.type.name === "soft_break") made.push({ type: "text", value: "\n" });
      else if (node.type.name === "hard_break" || node.type.name === "inset")
        made.push(asIs(node.attrs.source));
      else if (node.marks.some(({ type }) => type.name === "code"))
        made.push({ type: "inlineCode", value: node.text ?? "" });
      else made.push({ type: "text", value: node.text ?? "" });
      continue;
    }
    const run = from.slice(at, endOf(mark, from, at));
    at += run.length;
    const inside = phrasing(run, [...done, mark]);
    if (mark.type.name === "link") {
      const { href, title, bare, ref } = mark.attrs;
      const words = run.map((one) => one.textContent).join("");
      made.push(
        bare !== null &&
          bare === words &&
          run.every(({ marks }) => marks.length === done.length + 1)
          ? asIs(bare)
          : ref !== null
            ? ({
                type: "linkReference",
                identifier: ref.identifier,
                label: ref.label,
                referenceType: ref.type,
                children: inside,
              } as PhrasingContent)
            : { type: "link", url: href, title, children: inside as never },
      );
    } else made.push(...stressed(WRITTEN[mark.type.name as keyof typeof WRITTEN], inside));
  }
  return joined(made);
}
const inline = (node: Node) => phrasing(node.children, []);

function blockOf(node: Node): BlockContent {
  return held(bare(node), node);
}

function bare(node: Node): BlockContent {
  const { attrs } = node;
  const blocks = () => node.children.map(blockOf);
  switch (node.type.name) {
    case "heading":
      return { type: "heading", depth: attrs.level, children: inline(node) };
    case "blockquote":
      return { type: "blockquote", children: blocks() };
    case "bullet_list":
    case "ordered_list": {
      const ordered = node.type.name === "ordered_list";
      return {
        type: "list",
        ordered,
        ...(ordered ? { start: attrs.start } : {}),
        spread: attrs.spread,
        children: node.children.map(
          (item): ListItem =>
            held(
              {
                type: "listItem",
                checked: item.attrs.checked,
                spread: item.attrs.spread,
                // An item with no words is its sign alone.
                children:
                  item.childCount === 1 && item.content.size === 2
                    ? []
                    : item.children.map(blockOf),
              },
              item,
            ),
        ),
      };
    }
    case "code_block":
      return { type: "code", lang: attrs.lang, meta: attrs.meta, value: node.textContent };
    case "rule":
      return { type: "thematicBreak" };
    case "piece":
      return { type: "html", value: attrs.source };
    case "table":
      return {
        type: "table",
        align: (node.firstChild?.children ?? []).map((cell) => cell.attrs.align),
        children: node.children.map((row) => ({
          type: "tableRow",
          children: row.children.map(
            (cell): TableCell => ({ type: "tableCell", children: inline(cell) }),
          ),
        })),
      };
    default:
      return { type: "paragraph", children: inline(node) };
  }
}

interface How {
  /** A sign of money is written so that it does not open a formula. */
  readonly noFormula?: boolean;
  /** An empty line over every block, also where the file had none. */
  readonly apart?: boolean;
}
/** What is tried, in order, until what is written is read as what the page has. */
const WAYS: readonly How[] = [
  {},
  { noFormula: true },
  { apart: true },
  { noFormula: true, apart: true },
];

/** A block as Markdown, without the end of its last line. */
function writeBlock(node: Node, manner: Manner, how: How = {}): string {
  if (node.type.name === "piece") return node.attrs.source;
  return toMarkdown(blockOf(node), {
    ...manner,
    join: how.apart ? [] : [(_, one) => GAPS.get(one)],
    handlers: { asIs: ({ value }: { value: string }) => value } as Options["handlers"],
    extensions: [
      gfmToMarkdown({ tablePipeAlign: false }),
      ...(how.noFormula ? [mathToMarkdown()] : []),
    ],
  }).replace(/\n$/, "");
}

/** `source` with only the lines that are not the same in `before` and `after` put in. The three have the same lines in order. */
function patched(source: string, before: string, after: string): string | undefined {
  const [own, was, now] = [source, before, after].map((text) => text.split("\n")) as [
    string[],
    string[],
    string[],
  ];
  if (own.length !== was.length) return undefined;
  const { head, tail } = sameEnds(was, now, (one, other) => one === other);
  return [
    ...own.slice(0, head),
    ...now.slice(head, now.length - tail),
    ...own.slice(own.length - tail),
  ].join("\n");
}

/** Whether a block can be written by the page: line by line, what it writes is read as the same. */
export function canWrite(source: string, node: Node, manner: Manner, names: Names): boolean {
  const lines = source.split("\n").length;
  return WAYS.some((how) => {
    const text = writeBlock(node, manner, how);
    return (
      text === source ||
      (text.split("\n").length === lines && readAgain(text, names)?.eq(node) === true)
    );
  });
}

/** A row of a table that changed, written alone: a table of thousands of rows is not written again for a letter. */
function oneRow(
  source: string,
  node: Node,
  next: Node,
  manner: Manner,
  names: Names,
): string | undefined {
  if (node.type.name !== "table" || node.childCount !== next.childCount) return undefined;
  const lines = source.split("\n");
  if (lines.length !== node.childCount + 1) return undefined;
  const { head, tail } = sameEnds(node.children, next.children, (one, other) => one === other);
  if (head === 0 || head + tail !== node.childCount - 1) return undefined;
  const small = next.copy(Fragment.from([next.child(0), next.child(head)]));
  const [top = "", line = "", ...rest] = lines;
  const text = written(small, manner, names).split("\n");
  const own = text[2];
  if (rest.length === 0 || own === undefined || text.length !== 3) return undefined;
  const inset = /^ */.exec(lines[head + 1] ?? "")?.[0] ?? "";
  if (!readAgain([top, line, inset + own].join("\n"), names)?.eq(small)) return undefined;
  lines[head + 1] = inset + own;
  return lines.join("\n");
}

/** The text of a block that changed: the lines that the change does not touch stay as they were written. */
export function rewritten(
  { source, node }: { readonly source: string; readonly node: Node },
  next: Node,
  manner: Manner,
  names: Names,
): string {
  const quick = oneRow(source, node, next, manner, names);
  if (quick !== undefined) return quick;
  // A block may start some spaces inside its line, and then all its lines do.
  const inset = /^ */.exec(source)?.[0] ?? "";
  const write = (one: Node, how?: How) => writeBlock(one, manner, how).replace(/^(?=.)/gm, inset);
  for (const how of WAYS) {
    const kept = patched(source, write(node, how), write(next, how));
    if (kept !== undefined && readAgain(kept, names)?.eq(next)) return kept;
  }
  return written(next, manner, names, inset);
}

/** A block of the page as Markdown that is read as that block. */
export function written(node: Node, manner: Manner, names: Names, inset = ""): string {
  const ways = WAYS.map((how) => writeBlock(node, manner, how).replace(/^(?=.)/gm, inset));
  return ways.find((text) => readAgain(text, names)?.eq(node)) ?? (ways[0] as string);
}
