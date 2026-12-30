/** What a page can hold and Markdown cannot is made what it can, after each change: the page never shows what its file would not say. */
import type { Text } from "mdast";
import { gfmFromMarkdown } from "mdast-util-gfm";
import type { Mark, Node } from "prosemirror-model";
import { type EditorState, Plugin, type Transaction } from "prosemirror-state";
import { pageSchema } from "./schema.ts";

const { nodes, marks } = pageSchema;

/** A break of line where the file has only one line. */
export const lineInside = (held?: readonly Mark[]) =>
  nodes.inset.create({ source: "<br>", as: "text" }, null, held);

/** A bar that is written with no bar: in a row of a table a bar ends the cell. */
function withoutBar({ attrs }: Node): string {
  return attrs.as === "math"
    ? attrs.source.replace(/(\\*)\|/g, (all: string, before: string) =>
        before.length % 2 === 1 ? all : `${before}\\vert `,
      )
    : attrs.source.replace(/(\\*)\|/g, (all: string, before: string) =>
        before.length % 2 === 1 ? all : `${before}\\|`,
      );
}

/** The first row of a table is its head, every cell of a column stands as its head does, and all that a cell holds is one line. */
function table(tr: Transaction, own: Node, pos: number): void {
  const aligned = (own.firstChild?.children ?? []).map(({ attrs }) => attrs.align);
  own.forEach((row, rowAt, index) => {
    const type = index === 0 ? nodes.table_header : nodes.table_cell;
    row.forEach((cell, cellAt, column) => {
      const align = aligned[column] ?? null;
      const from = pos + 1 + rowAt + 1 + cellAt;
      if (cell.type !== type || cell.attrs.align !== align)
        tr.setNodeMarkup(from, type, { ...cell.attrs, align });
      oneLine(tr, cell, from);
    });
  });
}

/** What parts the lines of a cell or of a heading does not change their length: each is one place, before and after. */
function oneLine(tr: Transaction, own: Node, pos: number): void {
  own.forEach((node, offset) => {
    const at = pos + 1 + offset;
    if (node.type === nodes.hard_break) tr.replaceWith(at, at + 1, lineInside(node.marks));
    else if (node.type === nodes.soft_break)
      tr.replaceWith(at, at + 1, pageSchema.text(" ", node.marks));
    else if (node.type === nodes.inset && own.type !== nodes.heading) {
      const source = withoutBar(node);
      if (source !== node.attrs.source) tr.setNodeAttribute(at, "source", source);
    }
  });
}

/** The addresses in words as GitHub finds them: it is the code that reads them from the file. */
const transforms = gfmFromMarkdown().flatMap(({ transforms: own }) => own ?? []);
export function addressesIn(
  text: string,
): readonly { readonly from: number; readonly to: number; readonly href: string }[] {
  if (!/https?:\/\/|www\.|@/i.test(text)) return [];
  const words: Text = { type: "text", value: text };
  const paragraph = { type: "paragraph" as const, children: [words] };
  for (const transform of transforms) transform({ type: "root", children: [paragraph] });
  let at = 0;
  return (paragraph.children as { type: string; value?: string; url?: string; children?: Text[] }[])
    .map((one) => {
      const from = at;
      at += (one.value ?? one.children?.[0]?.value ?? "").length;
      return { from, to: at, href: one.type === "link" ? (one.url ?? "") : "" };
    })
    .filter(({ href }) => href !== "");
}

const isBare = (mark: Mark) => mark.type === marks.link && mark.attrs.bare !== null;
const others = ({ marks: own }: Node) => own.filter((mark) => !isBare(mark));
const sameMarks = (one: readonly Mark[], two: readonly Mark[]) =>
  one.length === two.length && one.every((mark, at) => mark.eq(two[at] as Mark));

/** An address written among words is a link, and goes where its letters say. */
function addresses(tr: Transaction, block: Node, pos: number, from: number, to: number): void {
  let run:
    | { text: string; at: number; end: number; held: readonly Mark[]; nodes: Node[] }
    | undefined;
  let last = "";
  const close = () => {
    if (run === undefined) return;
    const { text, at, end, held, nodes: own } = run;
    run = undefined;
    if (end < from || at > to) return;
    const found = addressesIn(text).filter((one) => one.from > 0 || !/[\p{L}\p{N}/]$/u.test(last));
    // Nothing is done where the marks are already those.
    let place = 0;
    const were = own.flatMap((node) => {
      const link = node.marks.find(isBare);
      const start = place;
      place += node.nodeSize;
      return link === undefined ? [] : [{ from: start, to: place, link }];
    });
    const same =
      were.length === found.length &&
      were.every(({ link, ...one }, index) => {
        const next = found[index];
        return (
          next?.from === one.from &&
          next.to === one.to &&
          next.href === link.attrs.href &&
          link.attrs.bare === text.slice(one.from, one.to)
        );
      });
    if (same) return;
    for (const { link, ...one } of were) tr.removeMark(at + one.from, at + one.to, link);
    if (held.some((mark) => mark.type === marks.link || mark.type === marks.code)) return;
    for (const one of found)
      tr.addMark(
        at + one.from,
        at + one.to,
        marks.link.create({ href: one.href, bare: text.slice(one.from, one.to) }),
      );
  };
  block.forEach((node, offset) => {
    const at = pos + 1 + offset;
    const held = others(node);
    if (run !== undefined && !(node.isText && sameMarks(run.held, held))) {
      const { text } = run;
      close();
      last = text;
    }
    if (!node.isText) {
      last = " ";
      return;
    }
    if (run === undefined) run = { text: "", at, end: at, held, nodes: [] };
    run.text += node.text ?? "";
    run.end = at + node.nodeSize;
    run.nodes.push(node);
  });
  close();
}

/** The part of the page that some changes touched. */
function touched(changes: readonly Transaction[], state: EditorState): readonly [number, number] {
  let [from, to] = [state.doc.content.size, 0];
  changes.forEach((change, index) => {
    change.mapping.maps.forEach((map, step) => {
      map.forEach((_, __, start, end) => {
        const place = (pos: number, side: number) =>
          changes
            .slice(index + 1)
            .reduce(
              (now, later) => later.mapping.map(now, side),
              change.mapping.slice(step + 1).map(pos, side),
            );
        from = Math.min(from, place(start, -1));
        to = Math.max(to, place(end, 1));
      });
    });
  });
  return [from, to];
}

export const asMarkdown = new Plugin({
  appendTransaction: (changes, _, state) => {
    if (!changes.some(({ docChanged }) => docChanged)) return null;
    // What comes from the file is as the file says it.
    if (changes.some((change) => change.getMeta("outside"))) return null;
    const tr = state.tr;
    const [from, to] = touched(changes, state);
    if (from > to) return null;
    state.doc.nodesBetween(
      Math.max(0, from - 1),
      Math.min(state.doc.content.size, to + 1),
      (node, pos) => {
        if (node.type === nodes.table) table(tr, node, pos);
        // The first two levels may have their words in several lines, over the sign that is under them.
        if (node.type === nodes.heading && node.attrs.level > 2) oneLine(tr, node, pos);
        if (node.isTextblock && node.type !== nodes.code_block) addresses(tr, node, pos, from, to);
        return !node.isTextblock;
      },
    );
    return tr.docChanged ? tr : null;
  },
});
