import {
  baseKeymap,
  chainCommands,
  exitCode,
  lift,
  setBlockType,
  toggleMark,
  wrapIn,
} from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  undoInputRule,
  wrappingInputRule,
} from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import type { Mark, MarkType, Node, NodeType } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import {
  type Command,
  type EditorState,
  NodeSelection,
  Plugin,
  Selection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { addRowAfter, goToNextCell, isInTable, TableMap, tableEditing } from "prosemirror-tables";
import { Decoration, DecorationSet } from "prosemirror-view";
import { asMarkdown, lineInside } from "./as-markdown.ts";
import { findPlugin } from "./find.ts";
import type { Names } from "./read.ts";
import { pageSchema } from "./schema.ts";

const { nodes, marks } = pageSchema;

/** The nearest node of a kind around the caret, and the place it starts at. */
function around(
  { $from }: EditorState["selection"],
  is: (type: NodeType) => boolean,
): { readonly node: Node; readonly pos: number } | undefined {
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (is(node.type)) return { node, pos: $from.before(depth) };
  }
  return undefined;
}

/* ---------- What is on where the caret is ---------- */

export function hasMark(state: EditorState, type: MarkType): boolean {
  const { from, to, empty, $from } = state.selection;
  return empty
    ? type.isInSet(state.storedMarks ?? $from.marks()) !== undefined
    : state.doc.rangeHasMark(from, to, type);
}

export type Style = "text" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "quote" | "code";
export function styleOf(state: EditorState): Style {
  const { parent } = state.selection.$from;
  if (parent.type === nodes.heading) return `h${parent.attrs.level}` as Style;
  if (parent.type === nodes.code_block) return "code";
  return around(state.selection, (type) => type === nodes.blockquote) ? "quote" : "text";
}

export type ListKind = "list" | "numbers" | "tasks";
const isList = (type: NodeType) => type === nodes.bullet_list || type === nodes.ordered_list;
export function listOf(state: EditorState): ListKind | undefined {
  const list = around(state.selection, isList);
  if (list === undefined) return undefined;
  if (list.node.firstChild?.attrs.checked !== null) return "tasks";
  return list.node.type === nodes.ordered_list ? "numbers" : "list";
}

/* ---------- What is done ---------- */

/** A paragraph, a heading, a quotation or a block of code. */
export const setStyle =
  (style: Style): Command =>
  (state, dispatch) => {
    const now = styleOf(state);
    if (now === style) return false;
    if (style === "quote") return wrapIn(nodes.blockquote)(state, dispatch);
    if (now === "quote" && style === "text") return lift(state, dispatch);
    if (style === "code") return setBlockType(nodes.code_block)(state, dispatch);
    return style === "text"
      ? setBlockType(nodes.paragraph)(state, dispatch)
      : setBlockType(nodes.heading, { level: Number(style.slice(1)) })(state, dispatch);
  };

/** Makes a list of the paragraphs, changes the one there is into the other kind, or takes it off when it is that kind. */
export const setList =
  (kind: ListKind): Command =>
  (state, dispatch) => {
    const now = listOf(state);
    if (now === kind) return liftListItem(nodes.list_item)(state, dispatch);
    const type = kind === "numbers" ? nodes.ordered_list : nodes.bullet_list;
    const checked = kind === "tasks" ? false : null;
    const dress = (tr: Transaction, list: { readonly node: Node; readonly pos: number }) => {
      const { gap, spread } = list.node.attrs;
      tr.setNodeMarkup(list.pos, type, { gap, spread });
      list.node.forEach((item, offset) => {
        tr.setNodeMarkup(list.pos + 1 + offset, null, { ...item.attrs, checked });
      });
      return tr;
    };
    if (now === undefined)
      return wrapInList(type)(
        state,
        dispatch &&
          ((tr) => {
            const list = around(tr.selection, isList);
            dispatch(list && kind === "tasks" ? dress(tr, list) : tr);
          }),
      );
    const list = around(state.selection, isList);
    if (list === undefined) return false;
    dispatch?.(dress(state.tr, list));
    return true;
  };

export const addTable: Command = (state, dispatch) => {
  const row = (cell: typeof nodes.table_cell) =>
    nodes.table_row.create(null, [cell.create(), cell.create(), cell.create()]);
  const table = nodes.table.create(null, [
    row(nodes.table_header),
    row(nodes.table_cell),
    row(nodes.table_cell),
  ]);
  return addBlock(table, 3)(state, dispatch);
};

/** Puts the caret in the words after the block at a place, which are new when there are none. */
function writeAfter(tr: Transaction, pos: number): Transaction {
  const after = pos + (tr.doc.nodeAt(pos)?.nodeSize ?? 0);
  if (tr.doc.nodeAt(after)?.isTextblock !== true) tr.insert(after, nodes.paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, after + 1));
}

/** What is written with a formula or another piece selected goes after it: a letter never takes a piece out. */
export const afterPiece =
  (words: string): Command =>
  (state, dispatch) => {
    const { selection } = state;
    if (!(selection instanceof NodeSelection)) return false;
    const { node, to } = selection;
    const tr = state.tr;
    if (node.isInline) tr.setSelection(TextSelection.create(tr.doc, to));
    else tr.insert(to, nodes.paragraph.create()).setSelection(TextSelection.create(tr.doc, to + 1));
    if (words !== "") tr.insertText(words);
    dispatch?.(tr.scrollIntoView());
    return true;
  };

const isFrontMatter = (node: Node | null) =>
  node?.type === nodes.piece && node.attrs.source.startsWith("---\n");

/** Past the last piece of the page, or over the first, there is always a place to write. */
const beyondPiece =
  (side: -1 | 1): Command =>
  (state, dispatch) => {
    const { selection, doc } = state;
    if (!(selection instanceof NodeSelection) || selection.node.isInline) return false;
    if (selection.$from.depth > 0) return false;
    const at = side === 1 ? selection.to : selection.from;
    if (at !== (side === 1 ? doc.content.size : 0)) return false;
    // The data at the start of a file is its start.
    if (side === -1 && isFrontMatter(selection.node)) return false;
    const tr = state.tr.insert(at, nodes.paragraph.create());
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
    return true;
  };

/** A place to write under a page that ends in something else. */
export const writeAtEnd: Command = (state, dispatch) => {
  if (state.doc.lastChild?.isTextblock && state.doc.lastChild.type !== nodes.code_block)
    return false;
  const at = state.doc.content.size;
  const tr = state.tr.insert(at, nodes.paragraph.create());
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
  return true;
};

/** Where the caret is when a page is opened: at its first words. */
export const firstWords = (doc: Node) =>
  Selection.findFrom(doc.resolve(0), 1, true) ?? Selection.atStart(doc);

/** Puts a block under the one of the caret, or in its place when that has no words; the caret goes `inside` it. */
export const addBlock =
  (block: Node, inside?: number): Command =>
  (state, dispatch) => {
    const { $from } = state.selection;
    // A cell of a table holds words alone, and a list is a poor place for a table: it goes after the whole block.
    const from = $from.depth === 0 ? $from.pos : $from.before(1);
    const own = state.doc.nodeAt(from);
    if (own === null) return false;
    const to = from + own.nodeSize;
    const tr =
      own.type === nodes.paragraph && own.content.size === 0
        ? state.tr.replaceWith(from, to, block)
        : state.tr.insert(to, block);
    const at = tr.mapping.maps.length > 0 && own.content.size === 0 && own.isTextblock ? from : to;
    if (inside === undefined) writeAfter(tr, at);
    else tr.setSelection(TextSelection.near(tr.doc.resolve(at + inside)));
    dispatch?.(tr.scrollIntoView());
    return true;
  };

/** The words with one link around a place. */
export function linkAt(
  state: EditorState,
  pos: number,
):
  | { readonly from: number; readonly to: number; readonly href: string; readonly bare: boolean }
  | undefined {
  const $pos = state.doc.resolve(pos);
  const { parent } = $pos;
  const start = $pos.start();
  let found: { from: number; to: number; href: string; bare: boolean } | undefined;
  parent.forEach((node, offset) => {
    const mark = marks.link.isInSet(node.marks);
    const [from, to] = [start + offset, start + offset + node.nodeSize];
    if (mark === undefined || to < pos || (from > pos && found?.to !== from)) return;
    if (found?.to === from && found.href === mark.attrs.href) found.to = to;
    else if (found === undefined || found.to < pos)
      found = { from, to, href: mark.attrs.href, bare: mark.attrs.bare !== null };
  });
  return found;
}

/** The words from one place to another go to an address, or to none. With no words, the address is what is read. */
export const setLink =
  (from: number, to: number, href: string): Command =>
  (state, dispatch) => {
    const tr = state.tr;
    const end = from === to && href !== "" ? from + href.length : to;
    if (from === to && href !== "") tr.insertText(href, from);
    tr.removeMark(from, end, marks.link);
    if (href !== "") tr.addMark(from, end, marks.link.create({ href }));
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, end)).removeStoredMark(marks.link));
    return true;
  };

/** Enter in a table goes to the cell under it, and after the last row out of the table: a cell of Markdown is one line. */
const cellUnder: Command = (state, dispatch) => {
  if (!isInTable(state)) return false;
  const cell = around(
    state.selection,
    (type) => type === nodes.table_cell || type === nodes.table_header,
  );
  const table = around(state.selection, (type) => type === nodes.table);
  if (cell === undefined || table === undefined) return false;
  const map = TableMap.get(table.node);
  const start = table.pos + 1;
  const { left, bottom } = map.findCell(cell.pos - start);
  if (bottom < map.height) {
    const to = start + map.positionAt(bottom, left, table.node) + 1;
    dispatch?.(state.tr.setSelection(TextSelection.near(state.doc.resolve(to))).scrollIntoView());
    return true;
  }
  const after = table.pos + table.node.nodeSize;
  const tr = state.tr;
  if (state.doc.nodeAt(after)?.isTextblock !== true) tr.insert(after, nodes.paragraph.create());
  dispatch?.(tr.setSelection(TextSelection.near(tr.doc.resolve(after + 1))).scrollIntoView());
  return true;
};

/** Tab in the last cell of a table begins a row, as in any word processor. */
const cellOfNewRow: Command = (state, dispatch, view) => {
  if (!isInTable(state)) return false;
  if (dispatch === undefined) return true;
  let next = state;
  addRowAfter(state, (tr) => {
    next = state.apply(tr);
    dispatch(tr);
  });
  return goToNextCell(1)(view?.state ?? next, dispatch);
};

/** In a list Tab is of the list, also where there is nothing to go under: it never jumps to another place of the page. */
const stayInList: Command = (state) => around(state.selection, isList) !== undefined;

/** Escape, and then Tab leaves the page: who writes with the keyboard alone is never held in a list or a table. */
const leaving = () => {
  let on = false;
  return {
    plugin: new Plugin({
      props: {
        handleKeyDown(_, { key }) {
          if (key === "Escape") on = true;
          else if (key !== "Tab" && key !== "Shift") on = false;
          return false;
        },
        handleDOMEvents: {
          blur() {
            on = false;
            return false;
          },
        },
      },
    }),
    unless:
      (command: Command): Command =>
      (state, dispatch, view) =>
        !on && command(state, dispatch, view),
  };
};

/** What an empty page says until something is written. */
const hintOf = (hint: () => string) =>
  new Plugin({
    props: {
      decorations({ doc }) {
        const only = doc.childCount === 1 ? doc.firstChild : null;
        if (only?.type !== nodes.paragraph || only.content.size > 0) return null;
        return DecorationSet.create(doc, [
          Decoration.node(0, only.nodeSize, { class: "is-hint", "data-hint": hint() }),
        ]);
      },
    },
  });

const newLine: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type.spec.code) return false;
  // A row of a table and a heading are one line in the file.
  const line =
    isInTable(state) || state.selection.$from.parent.type === nodes.heading
      ? lineInside()
      : nodes.hard_break.create();
  dispatch?.(state.tr.replaceSelectionWith(line).scrollIntoView());
  return true;
};

/** Three signs and Enter: a line across the page, or a block of code. */
const signsAlone: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== nodes.paragraph || $from.parentOffset < 3) return false;
  const words = $from.parent.textContent;
  const [from, to] = [$from.before(), $from.after()];
  if (/^(?:---|\*\*\*|___)$/.test(words)) {
    const tr = state.tr.replaceWith(from, to, [nodes.rule.create(), nodes.paragraph.create()]);
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, from + 2)).scrollIntoView());
    return true;
  }
  const code = /^```([^\s`]*)$/.exec(words);
  if (code === null) return false;
  const tr = state.tr.replaceWith(from, to, nodes.code_block.create({ lang: code[1] || null }));
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, from + 1)).scrollIntoView());
  return true;
};

const splitItem: Command = (state, dispatch) => {
  const item = around(state.selection, (type) => type === nodes.list_item);
  if (item === undefined) return false;
  const { attrs } = item.node;
  const next = { ...attrs, checked: attrs.checked === null ? null : false };
  return splitListItem(nodes.list_item, next)(state, dispatch);
};

const inCode =
  (text: string): Command =>
  (state, dispatch) => {
    if (!state.selection.$from.parent.type.spec.code) return false;
    dispatch?.(state.tr.insertText(text));
    return true;
  };

/* ---------- Signs of Markdown that become what they mean as they are written ---------- */

/** `**words**`: the signs go, and the words between them have the mark. */
const marked = (signs: string, pattern: RegExp, type: MarkType) =>
  new InputRule(pattern, (state, match, start, end) => {
    const words = match[1] ?? "";
    const open = start + match[0].length - words.length - 2 * signs.length;
    const from = open + signs.length;
    const tr = state.tr.delete(from + words.length, end).delete(open, from);
    return tr.addMark(open, open + words.length, type.create()).removeStoredMark(type);
  });
/** What is written in its own way inside the words: a formula, a link by name. */
const inset = (pattern: RegExp, as: "math" | "wikilink") =>
  new InputRule(pattern, (state, match, start, end) => {
    const source = match[1] ?? "";
    const from = start + match[0].length - source.length;
    return state.tr.replaceWith(from, end, nodes.inset.create({ source, as }));
  });

/** `[words](address)`, and what the file gives a name to: `[^1]`, `[words][name]`. */
const links = (names: () => Names) => [
  new InputRule(/(?:^|[^!\\\]])\[([^[\]]+)\]\((\S+)\)$/, (state, match, start, end) => {
    const [all, words = "", href = ""] = match;
    const from = start + all.length - (words.length + href.length + 4);
    return linked(state, from, end, words, marks.link.create({ href }));
  }),
  new InputRule(/(?:^|[^!\\\]])\[([^[\]]+)\]\[([^[\]]+)\]$/, (state, match, start, end) => {
    const [all, words = "", label = ""] = match;
    const to = names().get(label.toLowerCase());
    if (to === undefined) return null;
    const from = start + all.length - (words.length + label.length + 4);
    const ref = { identifier: label.toLowerCase(), label, type: "full" };
    const link = marks.link.create({ href: to.url, title: to.title, ref });
    return linked(state, from, end, words, link);
  }),
  new InputRule(/(\[\^[^[\]\s]+\])$/, (state, match, start, end) => {
    const source = match[1] ?? "";
    if (!names().has(source.slice(1, -1).toLowerCase())) return null;
    const from = start + match[0].length - source.length;
    return state.tr.replaceWith(from, end, nodes.inset.create({ source, as: "text" }));
  }),
];
/** The words between the first brackets stay, with a link; `end` is before the last sign, which is not written yet. */
function linked(state: EditorState, from: number, end: number, words: string, link: Mark) {
  const tr = state.tr.delete(from + 1 + words.length, end).delete(from, from + 1);
  return tr.addMark(from, from + words.length, link).removeStoredMark(marks.link);
}

const signs = (names: () => Names) =>
  inputRules({
    rules: [
      ...links(names),
      textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading, ([, level]) => ({
        level: level?.length ?? 1,
      })),
      wrappingInputRule(/^>\s$/, nodes.blockquote),
      wrappingInputRule(
        /^(\d+)[.)]\s$/,
        nodes.ordered_list,
        ([, start]) => ({ start: Number(start) }),
        ([, start], list) => list.childCount + list.attrs.start === Number(start),
      ),
      wrappingInputRule(/^[-+*]\s$/, nodes.bullet_list),
      new InputRule(/^\[([ xX]?)\]\s$/, (state, [, done], start, end) => {
        const item = around(state.selection, (type) => type === nodes.list_item);
        if (item === undefined || item.pos + 2 !== start) return null;
        const checked = done?.toLowerCase() === "x";
        return state.tr
          .delete(start, end)
          .setNodeMarkup(item.pos, null, { ...item.node.attrs, checked });
      }),
      marked("**", /(?:^|[^*\\])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, marks.strong),
      marked("*", /(?:^|[^*\\])\*([^*\s](?:[^*]*[^*\s])?)\*$/, marks.em),
      marked("~~", /(?:^|[^~\\])~~([^~\s](?:[^~]*[^~\s])?)~~$/, marks.strike),
      marked("`", /(?:^|[^`\\])`([^`]+)`$/, marks.code),
      // A formula has no space inside its signs, and money no sign after its number.
      inset(/(?:^|[^$\\\w])(\$[^$\s](?:[^$]*[^$\s])?\$)$/, "math"),
      inset(/(\[\[[^\]\n]+\]\])$/, "wikilink"),
    ],
  });

/** The keys that people know from word processors, over those of any text. */
export const pagePlugins = (openLink: Command, hint: () => string, names: () => Names) => {
  const leave = leaving();
  return [
    signs(names),
    asMarkdown,
    hintOf(hint),
    leave.plugin,
    keymap({
      "Mod-b": toggleMark(marks.strong),
      "Mod-i": toggleMark(marks.em),
      "Mod-k": openLink,
      "Mod-z": undo,
      "Mod-y": redo,
      "Mod-Shift-z": redo,
      "Mod-Shift-7": setList("numbers"),
      "Mod-Shift-8": setList("list"),
      "Mod-Shift-9": setList("tasks"),
      "Mod-Alt-0": setStyle("text"),
      "Mod-Alt-1": setStyle("h1"),
      "Mod-Alt-2": setStyle("h2"),
      "Mod-Alt-3": setStyle("h3"),
      ArrowDown: beyondPiece(1),
      ArrowRight: beyondPiece(1),
      ArrowUp: beyondPiece(-1),
      ArrowLeft: beyondPiece(-1),
      Backspace: undoInputRule,
      Enter: chainCommands(cellUnder, signsAlone, splitItem),
      "Shift-Enter": chainCommands(exitCode, newLine),
      Tab: leave.unless(
        chainCommands(
          goToNextCell(1),
          cellOfNewRow,
          sinkListItem(nodes.list_item),
          stayInList,
          inCode("  "),
        ),
      ),
      "Shift-Tab": leave.unless(chainCommands(goToNextCell(-1), liftListItem(nodes.list_item))),
    }),
    keymap(baseKeymap),
    tableEditing(),
    findPlugin(),
    history(),
  ];
};
