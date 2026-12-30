import type { PhrasingContent, Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { mathFromMarkdown } from "mdast-util-math";
import { gfm } from "micromark-extension-gfm";
import { math } from "micromark-extension-math";
import type { Mark, Node } from "prosemirror-model";
import { type As, pageSchema } from "./schema.ts";

const { nodes, marks } = pageSchema;

export const treeOf = (text: string): Root =>
  fromMarkdown(text, {
    extensions: [gfm(), math()],
    mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()],
  });

type Placed = {
  readonly position?:
    | {
        readonly start: { readonly line: number; readonly offset?: number | undefined };
        readonly end: { readonly line: number; readonly offset?: number | undefined };
      }
    | undefined;
};
export const spanOf = ({ position }: Placed): readonly [number, number] => [
  position?.start.offset ?? 0,
  position?.end.offset ?? 0,
];

interface Address {
  readonly url: string;
  readonly title: string | null;
}
/** Each name of a text with its address; a note at the foot has none. */
export type Names = ReadonlyMap<string, Address | undefined>;
/** What a block is read from. */
interface From {
  readonly text: string;
  readonly names: Names;
  readonly inCell?: boolean;
}

/** What the page has no way to write: the whole block is kept as it is. */
class NotOfThePage extends Error {}

const WIKILINK = /(\[\[[^\]\n]+\]\])/;

/** The words of a text: its line ends are places in it, and `[[a name]]` is one thing. */
function wordsOf(value: string, held: readonly Mark[], { inCell }: From): Node[] {
  return value.split("\n").flatMap((line, at) => [
    ...(at === 0 ? [] : [nodes.soft_break.create(null, null, held)]),
    ...line.split(WIKILINK).flatMap((part) => {
      if (part === "") return [];
      return WIKILINK.test(part)
        ? [
            nodes.inset.create(
              // A bar in a cell is written with its sign before it.
              { source: inCell ? part.replaceAll("|", "\\|") : part, as: "wikilink" },
              null,
              held,
            ),
          ]
        : [pageSchema.text(part, held)];
    }),
  ]);
}

function inlineOf(from: readonly PhrasingContent[], file: From, held: readonly Mark[]): Node[] {
  const { text, names } = file;
  const inset = (one: PhrasingContent, as: As) => {
    const source = text.slice(...spanOf(one));
    if (source.includes("\n")) throw new NotOfThePage();
    return [nodes.inset.create({ source, as }, null, held)];
  };
  return from.flatMap((one): Node[] => {
    const inside = (mark: Mark) =>
      "children" in one ? inlineOf(one.children, file, mark.addToSet(held)) : [];
    switch (one.type) {
      case "text":
        return wordsOf(one.value, held, file);
      case "strong":
        return inside(marks.strong.create());
      case "emphasis":
        return inside(marks.em.create());
      case "delete":
        return inside(marks.strike.create());
      case "inlineCode":
        return one.value === ""
          ? []
          : [pageSchema.text(one.value, marks.code.create().addToSet(held))];
      case "break": {
        const source = text.slice(...spanOf(one));
        return [nodes.hard_break.create({ source: source.replace("\r", "") }, null, held)];
      }
      case "link": {
        const bare = text.slice(...spanOf(one));
        const { url: href, title = null } = one;
        return inside(marks.link.create({ href, title, bare: /^[[<]/.test(bare) ? null : bare }));
      }
      case "linkReference": {
        // Its address is somewhere else in the file, under its name.
        const to = names.get(one.identifier);
        const ref = {
          identifier: one.identifier,
          label: one.label ?? null,
          type: one.referenceType,
        };
        return inside(marks.link.create({ href: to?.url ?? "", title: to?.title ?? null, ref }));
      }
      case "image":
        return inset(one, "image");
      case "inlineMath":
        return inset(one, "math");
      case "imageReference":
      case "footnoteReference":
      case "html":
        return inset(one, "text");
      default:
        throw new NotOfThePage();
    }
  });
}

/** The empty lines between two blocks one after the other. */
const between = (before: Placed | undefined, one: Placed): number | null =>
  before?.position && one.position ? one.position.start.line - before.position.end.line - 1 : null;

function blockOf(from: RootContent, file: From): Node {
  const blocks = (children: readonly RootContent[]) =>
    children.map((one, at) => {
      const block = blockOf(one, file);
      return "gap" in block.attrs
        ? block.type.create({ ...block.attrs, gap: between(children[at - 1], one) }, block.content)
        : block;
    });
  switch (from.type) {
    case "paragraph":
      return nodes.paragraph.create(null, inlineOf(from.children, file, []));
    case "heading":
      return nodes.heading.create({ level: from.depth }, inlineOf(from.children, file, []));
    case "blockquote":
      return nodes.blockquote.createChecked(null, blocks(from.children));
    case "list": {
      const items = from.children.map((item, at) => {
        const { checked = null, spread = false, children } = item;
        const inside = blocks(children);
        return nodes.list_item.createChecked(
          { checked, spread, gap: between(from.children[at - 1], item) },
          inside.length === 0 ? nodes.paragraph.create() : inside,
        );
      });
      const spread = from.spread === true;
      return from.ordered
        ? nodes.ordered_list.createChecked({ start: from.start ?? 1, spread }, items)
        : nodes.bullet_list.createChecked({ spread }, items);
    }
    case "code":
      return nodes.code_block.create(
        { lang: from.lang ?? null, meta: from.meta ?? null },
        from.value === "" ? null : pageSchema.text(from.value),
      );
    case "thematicBreak":
      return nodes.rule.create();
    case "table": {
      const wide = from.children[0]?.children.length ?? 0;
      const rows = from.children.map(({ children }, row) => {
        if (children.length !== wide) throw new NotOfThePage();
        const kind = row === 0 ? nodes.table_header : nodes.table_cell;
        return nodes.table_row.create(
          null,
          children.map((cell, column) =>
            kind.create(
              { align: from.align?.[column] ?? null },
              inlineOf(cell.children, { ...file, inCell: true }, []),
            ),
          ),
        );
      });
      return nodes.table.create(null, rows);
    }
    default:
      throw new NotOfThePage();
  }
}

/** A block as the page has it, or nothing when it is of the kinds that are kept as they are. */
export function pageBlock(from: RootContent, text: string, names: Names): Node | undefined {
  try {
    const block = blockOf(from, { text, names });
    block.check();
    return block;
  } catch {
    return undefined;
  }
}

/** The addresses that the text gives a name to, and the notes at its foot, in the order of the file. */
export function namesOf(root: Root): Names {
  const names = new Map<string, Address | undefined>();
  for (const one of root.children)
    if (one.type === "footnoteDefinition") names.set(`^${one.identifier}`, undefined);
    else if (one.type === "definition" && !names.has(one.identifier))
      names.set(one.identifier, { url: one.url, title: one.title ?? null });
  return names;
}

/** Lines that only give each name an address, for what has it in brackets to be read as what it is. */
export const definitionsOf = (names: Iterable<string>) =>
  [...names].map((name) => `[${name}]: x`).join("\n\n");

/** A single block written alone, read again; nothing when it is another number of blocks. */
export function readAgain(text: string, names: Names): Node | undefined {
  // Without its name in the file, a name in brackets is only words.
  const said = text.toLowerCase().replace(/\s+/g, " ");
  const named = [...names.keys()].filter((name) => said.includes(name));
  const whole = `${text}\n\n${definitionsOf(named)}`;
  const own = treeOf(whole).children.filter((one) => spanOf(one)[0] < text.length);
  return own.length === 1 && own[0] !== undefined && spanOf(own[0])[1] <= text.length
    ? pageBlock(own[0], whole, names)
    : undefined;
}
