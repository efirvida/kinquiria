/**
 * The text of a Markdown file and its page, kept as one (ADR-0060): the file is its text, and a change on the page is a change of
 * the lines it touches. Every block has the text it was read from, and a block that is not touched is never written again.
 */
import { Fragment, type Node } from "prosemirror-model";
import { definitionsOf, type Names, namesOf, pageBlock, spanOf, treeOf } from "./read.ts";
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
  const { tail } = sameEnds(was, now, (one, other) => one === other);
  // The last line of a file has no end: when it is no longer the last it ends as the first one.
  const endOf = (at: number) =>
    at < 0 || at >= own.length - 1 ? own[0]?.endsWith("\r") : own[at]?.endsWith("\r");
  return now
    .map((line, at) => {
      if (at === now.length - 1) return line;
      const place = at < now.length - tail ? at : own.length - (now.length - at);
      return endOf(place) ? `${line}\r` : line;
    })
    .join("\n");
}

const sameNames = (one: Names, two: Names) =>
  one.size === two.size &&
  [...one].every(([name, to]) => {
    const other = two.get(name);
    return two.has(name) && other?.url === to?.url && other?.title === to?.title;
  });

/**
 * The blocks of a text. The ones that `before` has as they are written keep their node; `outer` are the names of the file this text
 * is to be put in.
 */
export function readPage(
  file: string,
  { before, outer }: { readonly before?: PageText; readonly outer?: Names } = {},
): PageText {
  const text = file.replaceAll("\r\n", "\n");
  const front = FRONT_MATTER.exec(text)?.[0] ?? "";
  // Its place is kept: what is after it has the same offsets.
  const rest = front.replace(/[^\n]/g, " ") + text.slice(front.length);
  let root = treeOf(rest);
  let names = namesOf(root);
  const missing = new Map([...(outer ?? [])].filter(([name]) => !names.has(name)));
  if (missing.size > 0) {
    // Without its name in the text, a name in brackets is only words.
    const whole = treeOf(`${rest}\n\n${definitionsOf(missing.keys())}`);
    const children = whole.children.filter((one) => spanOf(one)[0] < rest.length);
    if (children.every((one) => spanOf(one)[1] <= rest.length)) {
      root = { ...whole, children };
      names = new Map([...missing, ...names]);
    }
  }
  const kept = new Map<string, Node>();
  if (before !== undefined && sameNames(before.names, names))
    for (const { source, node } of before.blocks) if (source !== "") kept.set(source, node);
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
    const own = kept.get(source);
    if (own !== undefined) {
      add(own, from, to);
      continue;
    }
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
  // What is over the first block of a file is over the first that says something.
  for (const { source, gap } of blocks)
    if (source !== "") text += (text === "" ? (blocks[0]?.gap ?? "") : gap) + source;
  return text + (wasEmpty && text !== "" ? "\n" : end);
}

export const docOfPage = ({ blocks }: PageText): Node =>
  nodes.doc.create(
    null,
    blocks.map(({ node }) => node),
  );

const SPACE = /^\s+$/;
/** The words of a block neither begin nor end with a space or a break of line: that is only where somebody is about to write. */
function closed(node: Node): Node {
  if (!node.isBlock || node.isLeaf || node.type === nodes.code_block) return node;
  if (!node.isTextblock) {
    const inside = node.children.map(closed);
    return inside.every((one, at) => one === node.child(at))
      ? node
      : node.copy(Fragment.from(inside));
  }
  const words = [...node.children];
  const isNothing = (one: Node | undefined) =>
    one?.type === nodes.hard_break ||
    one?.type === nodes.soft_break ||
    (one?.isText === true && !isCode(one) && SPACE.test(one.text ?? ""));
  while (isNothing(words.at(-1))) words.pop();
  while (isNothing(words[0])) words.shift();
  const [first, last] = [words[0], words.at(-1)];
  if (first?.isText && !isCode(first))
    words[0] = first.cut(/^\s*/.exec(first.text ?? "")?.[0].length ?? 0);
  const end = words.at(-1);
  if (last?.isText && !isCode(last) && end)
    words[words.length - 1] = end.cut(0, (end.text ?? "").trimEnd().length);
  return words.length === node.childCount && words[0] === first && words.at(-1) === last
    ? node
    : node.copy(Fragment.from(words));
}
const isCode = ({ marks }: Node) => marks.some(({ type }) => type.name === "code");

/** Whether two blocks are still two with only that between them. */
const holds = (over: Block, gap: string, under: Block) =>
  (gap.match(/\n/g)?.length ?? 0) > 1 ||
  treeOf(over.source + gap + under.source).children.length === 2;

/** The blocks after a change of the page. `known` are those of the file as it was opened: one that is again as it was has its text. */
export function changedPage(page: PageText, doc: Node, known: readonly Block[] = []): PageText {
  const before = page.blocks;
  const after = doc.children;
  const { head, tail } = sameEnds(before, after, ({ node }, one) => node === one);
  const were = before.slice(head, before.length - tail);
  const are = after.slice(head, after.length - tail);
  if (were.length === 0 && are.length === 0) return page;
  const backOf = (node: Node) => known.findIndex((one) => one.node.eq(node));
  const made = are.map((node, at): Block => {
    // One that goes on as it was is found also when there is another number of blocks.
    const old =
      were.length === are.length ? were[at] : (were.find((one) => one.node === node) ?? were[at]);
    const gap = APART;
    if (old?.node.eq(node)) return { node, source: old.source, gap };
    const back = known[backOf(node)];
    if (back !== undefined) return { node, source: back.source, gap };
    if (node.type === nodes.paragraph && node.content.size === 0) return { node, source: "", gap };
    const next = closed(node);
    if (old === undefined || old.source === "" || old.node.type !== node.type)
      return { node, source: written(next, page.manner, page.names), gap };
    const manner = mannerOf(old.source, page.manner);
    return { node, source: rewritten(old, next, manner, page.names), gap };
  });
  const blocks = [...before.slice(0, head), ...made, ...before.slice(before.length - tail)];
  // What is between two blocks stays while they are of the kinds they were: a list may be right under its words.
  for (let at = head; at <= head + made.length && at < blocks.length; at++) {
    const block = blocks[at] as Block;
    const over = blocks[at - 1];
    if (over === undefined) {
      blocks[at] = { ...block, gap: before[0]?.gap ?? "" };
      continue;
    }
    const back = known.findIndex(
      ({ node }, index) => node.eq(block.node) && known[index - 1]?.node.eq(over.node),
    );
    // Where it was: counted from the start, or from the end for what is under the change.
    const place = at < head + made.length ? at : before.length - (blocks.length - at);
    const [was, wasOver] = [before[place], before[place - 1]];
    const gap =
      known[back]?.gap ??
      (was?.node.type === block.node.type && wasOver?.node.type === over.node.type
        ? was.gap
        : APART);
    const words = blocks.slice(0, at).findLast(({ source }) => source !== "");
    const isKept =
      block.source === "" || words === undefined || gap === APART || holds(words, gap, block);
    blocks[at] = { ...block, gap: isKept ? gap : APART };
  }
  // A line across the page at its start is not the start of the data of a file.
  const top = blocks.findIndex(({ source }) => source !== "");
  const own = blocks[top];
  const next = { ...page, blocks };
  if (own?.node.type === nodes.rule && FRONT_MATTER.test(textOfPage(next)))
    blocks[top] = { ...own, source: "***" };
  // What gives a name to an address or to a note is a piece.
  if ([...were, ...made].some(({ node }) => node.type === nodes.piece))
    return { ...next, names: namesOf(treeOf(textOfPage(next))) };
  return next;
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
