/**
 * The text of a Markdown file and its page, kept as one (ADR-0060): the file is its text, and a change on the page is a change of
 * the lines it touches. Every block has the text it was read from, and a block that is not touched is never written again.
 */
import type { Node } from "prosemirror-model";
import { type Names, namesOf, pageBlock, spanOf, treeOf } from "./read.ts";
import { sameEnds } from "./same-ends.ts";
import { pageSchema } from "./schema.ts";
import { canWrite, type Manner, mannerOf, rewritten, written } from "./write.ts";

export interface Block {
  readonly node: Node;
  /** Its text, with the ends of line as `\n`; empty for a paragraph that has nothing yet. */
  readonly source: string;
  /** What is between the block before and this one, or the start of the file. */
  readonly gap: string;
}
export interface PageText {
  readonly blocks: readonly Block[];
  /** What is after the last block. */
  readonly end: string;
  /** The file had nothing: what is written in it ends with the end of a line, as a text does. */
  readonly wasEmpty: boolean;
  readonly manner: Manner;
  readonly names: Names;
}

const FRONT_MATTER = /^---\n(?:[\s\S]*?\n)?---(?=\n|$)/;
const APART = "\n\n";
const { nodes } = pageSchema;
const emptyParagraph = () => nodes.paragraph.create();

/** `text`, whose lines end in `\n`, with the end that each line has in the file: a new one ends as the first of the file. */
export function withEnds(file: string, text: string): string {
  if (!file.includes("\r\n")) return text;
  const own = file.split("\n");
  const [was, now] = [own.map((line) => line.replace(/\r$/, "")), text.split("\n")];
  const { head, tail } = sameEnds(was, now, (one, other) => one === other);
  const end = own[0]?.endsWith("\r") ? "\r" : "";
  const from = own.length - tail;
  const middle = now.slice(head, now.length - tail).map((line, at) =>
    // The last line of a file has no end.
    head + at === now.length - 1
      ? line
      : line + (own[head + at]?.endsWith("\r") === false ? "" : "\r"),
  );
  return [...own.slice(0, head), ...middle, ...own.slice(from)].join("\n");
}

/** The blocks of a text. */
export function readPage(file: string): PageText {
  const text = file.replaceAll("\r\n", "\n");
  const front = FRONT_MATTER.exec(text)?.[0] ?? "";
  // Its place is kept: what is after it has the same offsets.
  const rest = front.replace(/[^\n]/g, " ") + text.slice(front.length);
  const root = treeOf(rest);
  const names = namesOf(root);
  const manner = mannerOf(text);
  const blocks: Block[] = [];
  let at = 0;
  const add = (node: Node, from: number, to: number) => {
    blocks.push({ node, source: text.slice(from, to), gap: text.slice(at, from) });
    at = to;
  };
  if (front !== "") add(nodes.piece.create({ source: front }), 0, front.length);
  for (const one of root.children) {
    const [start, to] = spanOf(one);
    // The spaces before it in its line are its own: the lines under it are measured from the same place.
    const from =
      start -
      (/ *$/.exec(rest.slice(rest.lastIndexOf("\n", start - 1) + 1, start))?.[0].length ?? 0);
    const source = text.slice(from, to);
    const node = pageBlock(one, rest, names);
    add(
      node !== undefined && canWrite(source, node, mannerOf(source, manner), names)
        ? node
        : nodes.piece.create({ source }),
      from,
      to,
    );
  }
  if (blocks.length === 0) blocks.push({ node: emptyParagraph(), source: "", gap: "" });
  return {
    blocks,
    end: text.slice(at),
    wasEmpty: text === "",
    manner: { ...manner, setext: false, fences: true },
    names,
  };
}

/** The file the blocks make, with `\n` at the end of every line: `withEnds` gives it the ends it has. */
export function textOfPage({ blocks, end, wasEmpty }: PageText): string {
  let text = "";
  for (const { source, gap } of blocks) if (source !== "") text += gap + source;
  return text + (wasEmpty && text !== "" ? "\n" : end);
}

export const docOfPage = ({ blocks }: PageText): Node =>
  nodes.doc.create(
    null,
    blocks.map(({ node }) => node),
  );

/** The blocks after a change of the page. `known` are those of the file as it was opened: one that is again as it was has its text. */
export function changedPage(page: PageText, doc: Node, known: readonly Block[] = []): PageText {
  const before = page.blocks;
  const after = doc.children;
  const { head, tail } = sameEnds(before, after, ({ node }, one) => node === one);
  const were = before.slice(head, before.length - tail);
  const are = after.slice(head, after.length - tail);
  if (were.length === 0 && are.length === 0) return page;
  const paired = were.length === are.length;
  const sameKinds = paired && are.every((node, at) => node.type === were[at]?.node.type);
  const parted = (gap: string | undefined, isFirst: boolean) =>
    gap !== undefined && (isFirst || sameKinds || (gap.match(/\n/g)?.length ?? 0) > 1)
      ? gap
      : APART;
  const made = are.map((node, at): Block => {
    const old = were[at];
    const gap = parted(at === 0 || paired ? old?.gap : undefined, head + at === 0);
    if (old?.node.eq(node)) return { node, source: old.source, gap };
    const back = known.find((one) => one.node.eq(node));
    if (back !== undefined) return { node, source: back.source, gap };
    if (node.type === nodes.paragraph && node.content.size === 0) return { node, source: "", gap };
    if (old === undefined || old.source === "" || old.node.type !== node.type)
      return { node, source: written(node, page.manner, page.names), gap };
    const manner = mannerOf(old.source, page.manner);
    return { node, source: rewritten(old, node, manner, page.names), gap };
  });
  const rest = before.slice(before.length - tail).map((block, at) => {
    if (at > 0) return block;
    // What was first in the file is no longer, or what is now first has no block over it.
    const isFirst = head + made.length === 0;
    if (isFirst) return { ...block, gap: before[0]?.gap ?? "" };
    return { ...block, gap: head + were.length === 0 ? APART : parted(block.gap, false) };
  });
  const blocks = [...before.slice(0, head), ...made, ...rest];
  if (head === 0 && were.length === 0 && made[0] !== undefined)
    blocks[0] = { ...made[0], gap: before[0]?.gap ?? "" };
  return { ...page, blocks };
}

/** Another text of the same file (the source beside it, another program): the blocks that are the same keep their node. */
export function sameNodes(page: PageText, next: PageText): PageText {
  const left = [...page.blocks];
  return {
    ...next,
    blocks: next.blocks.map((block) => {
      const at = left.findIndex((one) => one.source === block.source && one.node.eq(block.node));
      const [own] = at < 0 ? [] : left.splice(0, at + 1).slice(-1);
      return own === undefined ? block : { ...block, node: own.node };
    }),
  };
}
