import { useLingui } from "@lingui/react/macro";
import { DOMSerializer, type Mark, type Node, Slice } from "prosemirror-model";
import { type Command, EditorState, NodeSelection, TextSelection } from "prosemirror-state";
import { Mapping } from "prosemirror-transform";
import { EditorView, type MarkView, type NodeView } from "prosemirror-view";
import {
  type RefObject,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { afterPiece, firstWords, linkAt, pagePlugins, writeAtEnd } from "./commands";
import { DrawnPiece } from "./DrawnPiece";
import { lookFor, lookNext } from "./find";
import { OpenPiece } from "./OpenPiece";
import { changedPage, docOfPage, readPage, sameNodes, textOfPage, withEnds } from "./page-text";
import { pastedHtml } from "./pasted";
import type { Names } from "./read";
import { sameEnds } from "./same-ends";
import { pageSchema } from "./schema";
import { mannerOf, written } from "./write";

const { nodes } = pageSchema;

export interface PageHandle {
  /** Does a command where the caret is; what it answers is whether it could. */
  run(command: Command): boolean;
  /** Opens the address of the link at the caret, or of the words selected. */
  link(): void;
  /** Opens a formula to be written where the caret is. */
  formula(): void;
  paste(plain: boolean): void;
  selected(): string;
  focus(): void;
  /** Marks where these words are, and shows the first from the caret on; none takes the marks away. */
  find(words: string): void;
  findNext(by: 1 | -1): void;
}

/** What is open to be changed: an address, or a piece that is written in its own way. */
export type Opened =
  | {
      readonly kind: "link";
      readonly from: number;
      readonly to: number;
      readonly href: string;
      /** It is the address itself among the words: it is a link while it is written. */
      readonly bare?: boolean;
    }
  | {
      readonly kind: "piece";
      readonly pos: number;
      readonly source: string;
      readonly alone: boolean;
    }
  | { readonly kind: "formula"; readonly pos: number };

/** A piece that React draws inside the page. */
interface Held {
  readonly id: number;
  readonly dom: HTMLElement;
  node: Node;
}

/** The blocks of a text that is pasted as Markdown. */
function sliceOf(text: string, outer: Names): Slice {
  const doc = docOfPage(readPage(text.replaceAll("\r\n", "\n"), { outer }));
  const only = doc.childCount === 1 && doc.firstChild?.type === nodes.paragraph;
  return new Slice(doc.content, only ? 1 : 0, only ? 1 : 0);
}

/** What is copied, as text: Markdown when it is more than words of one block. */
function textOf({ content, openStart }: Slice): string {
  const words = () => content.textBetween(0, content.size, "\n", (leaf) => leaf.textContent);
  if (content.childCount === 1 && openStart > 0 && content.firstChild?.isTextblock) return words();
  try {
    const manner = mannerOf("");
    return content.content.map((node) => written(node, manner, new Map())).join("\n\n");
  } catch {
    // Some cells of a table, or a part of a list, is no Markdown by itself.
    return words();
  }
}

/**
 * A Markdown text as a page that is written in. The text is the file's: a change here is a change of the lines it touches, and the
 * rest stays as it is, byte by byte (`page-text.ts`).
 */
export function PageEditor({
  text,
  onText,
  label,
  readOnly,
  path,
  follow,
  onState,
  onContextMenu,
  onPicture,
  handle,
}: {
  text: string;
  onText(text: string): void;
  label: string;
  readOnly: boolean;
  /** The file it is, from which its links and pictures are found. */
  path: string;
  /** Goes to an address of the text. */
  follow(address: string): void;
  onState(state: EditorState): void;
  onContextMenu(at: { x: number; y: number }): void;
  /** Keeps a picture beside the file, and says its name there; nothing when it could not. */
  onPicture(picture: Blob): Promise<string | undefined>;
  handle: RefObject<PageHandle | null>;
}) {
  const { t } = useLingui();
  const sheet = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const page = useRef<ReturnType<typeof readPage>>(null);
  page.current ??= readPage(text);
  /** The blocks as the file last had them, for what is undone to be as it was written. */
  const known = useRef(page.current.blocks);
  /** The text this page last knew: another one comes from outside it. */
  const seen = useRef(text);
  /** What was given last, and what this page said since: while the application has not given that back, it is not another's. */
  const given = useRef(text);
  const said = useRef<string[]>([]);
  const isOutside = (next: string) => {
    if (next === given.current) return false;
    given.current = next;
    const own = said.current.lastIndexOf(next);
    said.current = own < 0 ? [] : said.current.slice(own + 1);
    return own < 0 && next !== seen.current;
  };
  const held = useRef(new Map<number, Held>());
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [opened, setOpened] = useState<Opened>();
  const [names] = useState(() => (): Names => page.current?.names ?? new Map());
  /** How the page changed since something was opened over it: what is opened stays with what it is of. */
  const moved = useRef(new Mapping());
  const [open] = useState(() => (what: Opened) => {
    moved.current = new Mapping();
    setOpened(what);
  });
  const openLink = () => {
    const { current } = view;
    if (current === null || readOnly) return true;
    const { from, to, empty, $from } = current.state.selection;
    if ($from.parent.type.spec.code) return true;
    const link = linkAt(current.state, from);
    open({
      kind: "link",
      ...(link && (empty || to <= link.to) ? link : { from, to, href: "" }),
    });
    return true;
  };

  /** The pictures that are pasted or dropped are kept as files, one after another, and go where the caret is then. */
  const putPictures = async (pictures: readonly Blob[]) => {
    for (const picture of pictures) {
      const name = await onPicture(picture);
      const { current } = view;
      if (name === undefined || current === null) continue;
      const source = `![](${encodeURI(name)})`;
      const drawn = nodes.inset.create({ source, as: "image" });
      const { tr, selection } = current.state;
      const { $from } = selection;
      if ($from.parent.type.spec.code) {
        // Code has no pictures: it goes in a paragraph of its own after it.
        const after = $from.after();
        tr.insert(after, nodes.paragraph.create(null, drawn));
        tr.setSelection(TextSelection.create(tr.doc, after + 1 + drawn.nodeSize));
      } else tr.replaceSelectionWith(drawn);
      current.dispatch(tr.scrollIntoView());
      current.focus();
    }
  };

  const latest = { text, onText, readOnly, follow, onState, openLink, open, names, putPictures };
  const now = useRef(latest);
  now.current = latest;

  const [openAddress] = useState(() => (address: string) => now.current.follow(address));
  /** Takes what the file says now, when it was changed in another place. */
  const takeText = useRef(() => {});
  takeText.current = () => {
    const { current } = view;
    if (current === null || page.current === null) return;
    // Who is in the middle of a letter with an accent finishes it.
    if (current.composing || !isOutside(now.current.text)) return;
    seen.current = now.current.text;
    const next = sameNodes(page.current, readPage(seen.current, { before: page.current }));
    const { doc } = current.state;
    const all = next.blocks.map(({ node }) => node);
    const { head, tail } = sameEnds(doc.children, all, (one, other) => one === other);
    const placeOf = (index: number) =>
      doc.children.slice(0, index).reduce((sum, { nodeSize }) => sum + nodeSize, 0);
    page.current = next;
    known.current = next.blocks;
    if (head === doc.childCount && head === all.length) return;
    current.dispatch(
      current.state.tr
        .replaceWith(
          placeOf(head),
          placeOf(doc.childCount - tail),
          all.slice(head, all.length - tail),
        )
        .setMeta("outside", true)
        .setMeta("addToHistory", false),
    );
  };

  useLayoutEffect(() => {
    const mount = sheet.current;
    if (mount === null || page.current === null) return;
    let ids = 0;
    const drawn =
      (tag: "div" | "span") =>
      (node: Node): NodeView => {
        const dom = document.createElement(tag);
        dom.contentEditable = "false";
        const own: Held = { id: ids++, dom, node };
        held.current.set(own.id, own);
        redraw();
        return {
          dom,
          update(next) {
            if (next.type !== own.node.type) return false;
            own.node = next;
            redraw();
            return true;
          },
          ignoreMutation: () => true,
          destroy() {
            held.current.delete(own.id);
            redraw();
          },
        };
      };
    const task = (node: Node, own: EditorView, getPos: () => number | undefined): NodeView => {
      const dom = document.createElement("li");
      const box = document.createElement("input");
      const contentDOM = document.createElement("div");
      box.type = "checkbox";
      box.contentEditable = "false";
      const show = ({ attrs }: Node) => {
        dom.className = "is-task";
        box.checked = attrs.checked;
        box.disabled = now.current.readOnly;
        box.setAttribute("aria-label", mount.dataset[attrs.checked ? "done" : "todo"] ?? "");
      };
      show(node);
      box.addEventListener("change", () => {
        const pos = getPos();
        if (pos !== undefined)
          own.dispatch(own.state.tr.setNodeAttribute(pos, "checked", box.checked));
      });
      dom.append(box, contentDOM);
      return {
        dom,
        contentDOM,
        update(next) {
          if (next.type !== node.type || next.attrs.checked === null) return false;
          show(next);
          return true;
        },
        stopEvent: ({ target }) => target === box,
        ignoreMutation: (record) => record.target === box || record.target === dom,
      };
    };
    const link = (mark: Mark): MarkView => {
      const dom = document.createElement("a");
      dom.href = "#";
      dom.dataset.href = mark.attrs.href;
      dom.title = `${mark.attrs.title ?? mark.attrs.href}\n${mount.dataset.follow ?? ""}`;
      // Another program (a translator, a reader of the screen) may write on it: its address is not read back from it.
      return { dom, ignoreMutation: ({ type }) => type === "attributes" };
    };
    const plain = DOMSerializer.fromSchema(pageSchema);
    const takes = () => {
      takeText.current();
      return false;
    };
    const doc = docOfPage(page.current);
    const made = new EditorView(
      { mount },
      {
        state: EditorState.create({
          doc,
          selection: firstWords(doc),
          plugins: pagePlugins(
            () => now.current.openLink(),
            () => mount.dataset.hint ?? "",
            () => now.current.names(),
          ),
        }),
        editable: () => !now.current.readOnly,
        nodeViews: {
          piece: drawn("div"),
          inset: drawn("span"),
          list_item: (node, own, getPos) => {
            if (node.attrs.checked !== null) return task(node, own, getPos);
            const { dom, contentDOM } = DOMSerializer.renderSpec(document, ["li", 0]);
            return {
              dom,
              ...(contentDOM ? { contentDOM } : {}),
              update: (next) => next.type === node.type && next.attrs.checked === null,
            };
          },
        },
        markViews: { link },
        clipboardSerializer: plain,
        clipboardTextSerializer: textOf,
        // Text that is pasted is read as Markdown; "as plain text", as its words.
        clipboardTextParser: (pasted, _, asPlain) =>
          asPlain ? (null as unknown as Slice) : sliceOf(pasted, now.current.names()),
        handlePaste(own, event) {
          const pictures = picturesOf(event.clipboardData);
          // A table of a spreadsheet, or words of a word processor, come with a picture of themselves.
          if (pictures.length > 0 && !event.clipboardData?.types.includes("text/plain")) {
            void now.current.putPictures(pictures);
            return true;
          }
          // An editor of code gives its colours as a page: its text is what was copied.
          if (!event.clipboardData?.types.includes("vscode-editor-data")) return false;
          return own.pasteText(event.clipboardData.getData("text/plain"));
        },
        handleDrop(own, event, _, moved) {
          const pictures = picturesOf(event.dataTransfer);
          if (moved || pictures.length === 0) return false;
          event.preventDefault();
          const at = own.posAtCoords({ left: event.clientX, top: event.clientY });
          if (at)
            own.dispatch(
              own.state.tr.setSelection(TextSelection.near(own.state.doc.resolve(at.pos))),
            );
          void now.current.putPictures(pictures);
          return true;
        },
        transformPastedHTML: pastedHtml,
        // A letter never takes a formula or another piece out: it goes after it.
        handleTextInput: (own, _, __, words) => afterPiece(words)(own.state, own.dispatch, own),
        handleClick(own, __, event) {
          const end = own.dom.lastElementChild?.getBoundingClientRect().bottom ?? 0;
          if (event.target === own.dom && event.clientY > end && !now.current.readOnly)
            return writeAtEnd(own.state, own.dispatch, own);
          const address =
            event.target instanceof Element
              ? event.target.closest<HTMLElement>("a[data-href]")?.dataset.href
              : undefined;
          if (address === undefined || !(event.ctrlKey || event.metaKey || now.current.readOnly))
            return false;
          now.current.follow(address);
          return true;
        },
        handleClickOn(_, __, node, pos, event, direct) {
          if (!direct || event.button !== 0 || now.current.readOnly) return false;
          if (node.type !== nodes.piece && node.type !== nodes.inset) return false;
          now.current.open(pieceAt(node, pos));
          return false;
        },
        handleKeyDown(own, event) {
          const { selection } = own.state;
          if (event.key !== "Enter" || !(selection instanceof NodeSelection)) return false;
          if (selection.node.type !== nodes.piece && selection.node.type !== nodes.inset)
            return false;
          now.current.open(pieceAt(selection.node, selection.from));
          return true;
        },
        handleDOMEvents: {
          // A link of a page is followed by this application, never by the window.
          click: (_, event) => {
            if (event.target instanceof Element && event.target.closest("a"))
              event.preventDefault();
            return false;
          },
          focus: takes,
          // What another program wrote in the file is taken before a key changes it.
          keydown: takes,
          beforeinput: takes,
          compositionstart(own) {
            afterPiece("")(own.state, own.dispatch, own);
            return false;
          },
          compositionend() {
            setTimeout(() => takeText.current(), 50);
            return false;
          },
        },
        dispatchTransaction(tr) {
          const state = made.state.apply(tr);
          made.updateState(state);
          moved.current.appendMapping(tr.mapping);
          if (tr.docChanged && page.current !== null) {
            if (tr.getMeta("outside"))
              page.current = {
                ...page.current,
                blocks: page.current.blocks.map((block, at) => ({
                  ...block,
                  node: state.doc.maybeChild(at) ?? block.node,
                })),
              };
            else {
              page.current = changedPage(page.current, state.doc, known.current);
              seen.current = withEnds(seen.current, textOfPage(page.current));
              said.current.push(seen.current);
              now.current.onText(seen.current);
            }
          }
          now.current.onState(state);
        },
      },
    );
    // A key that means something here means that alone: Ctrl+K is a link, and not the palette. Escape
    // closes what is open around the page.
    mount.addEventListener("keydown", (event) => {
      if (event.defaultPrevented && event.key !== "Escape") event.stopPropagation();
    });
    view.current = made;
    now.current.onState(made.state);
    return () => {
      made.destroy();
      view.current = null;
    };
    // The page of a file is made once: the viewer gives each file its own.
    // biome-ignore lint/correctness/useExhaustiveDependencies: what changes is read from `now`
  }, []);

  // The source beside it is written letter by letter: the page follows it when it rests.
  useEffect(() => {
    if (given.current === text) return;
    const timer = setTimeout(() => takeText.current(), 120);
    return () => clearTimeout(timer);
  }, [text]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `editable` is read again when it changes
  useEffect(() => view.current?.setProps({}), [readOnly]);

  useImperativeHandle(handle, () => ({
    run(command) {
      const { current } = view;
      if (current === null) return false;
      current.focus();
      return command(current.state, current.dispatch, current);
    },
    link: () => void openLink(),
    formula() {
      const { current } = view;
      if (current) open({ kind: "formula", pos: current.state.selection.from });
    },
    paste(asPlain) {
      const { current } = view;
      if (current === null) return;
      current.focus();
      void pasteFrom(current, asPlain, putPictures);
    },
    selected() {
      const { state } = view.current ?? {};
      if (state === undefined) return "";
      const { from, to } = state.selection;
      return state.doc.textBetween(from, to, "\n", (leaf) => leaf.textContent);
    },
    focus: () => view.current?.focus(),
    find: (words) => view.current?.dispatch(lookFor(view.current.state, words)),
    findNext: (by) => view.current?.dispatch(lookNext(view.current.state, by)),
  }));

  const close = (command?: Command) => {
    setOpened(undefined);
    const { current } = view;
    if (current === null) return;
    command?.(current.state, current.dispatch, current);
    current.focus();
  };
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the page is rich text, which no textarea holds */}
      <div
        ref={sheet}
        role="textbox"
        aria-multiline="true"
        aria-readonly={readOnly}
        aria-label={label}
        data-own-ctrl-k={!readOnly || undefined}
        data-hint={t`Write here. # makes a heading, - a list and $ a formula.`}
        data-done={t`Done`}
        data-todo={t`To do`}
        data-follow={t`Ctrl+click goes there`}
        tabIndex={0}
        onContextMenu={(event) => {
          event.preventDefault();
          const { current } = view;
          const at = current?.posAtCoords({ left: event.clientX, top: event.clientY });
          // The menu is of the place that is pressed, and of what is selected when that is it.
          if (current && at) {
            const { from, to } = current.state.selection;
            if (at.pos < from || at.pos > to)
              current.dispatch(
                current.state.tr.setSelection(
                  TextSelection.near(current.state.doc.resolve(at.pos)),
                ),
              );
          }
          onContextMenu({ x: event.clientX, y: event.clientY });
        }}
        onKeyDown={(event) => {
          if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
          event.preventDefault();
          const { current } = view;
          const at = current?.coordsAtPos(current.state.selection.from);
          onContextMenu({ x: at?.left ?? 0, y: at?.bottom ?? 0 });
        }}
      />
      {[...held.current.values()].map(({ id, dom, node }) =>
        createPortal(
          <DrawnPiece
            source={node.attrs.source}
            inline={node.isInline}
            path={path}
            onOpen={openAddress}
          />,
          dom,
          id,
        ),
      )}
      {opened && view.current && (
        <OpenPiece
          key={JSON.stringify(opened)}
          opened={opened}
          view={view.current}
          follow={follow}
          moved={moved}
          names={names}
          onClose={close}
        />
      )}
    </>
  );
}

const pieceAt = (node: Node, pos: number): Opened => ({
  kind: "piece",
  pos,
  source: node.attrs.source,
  alone: node.isBlock,
});

const picturesOf = (data: DataTransfer | null): File[] =>
  [...(data?.files ?? [])].filter(({ type }) => /^image\/(png|jpeg|gif|webp)$/.test(type));

async function pasteFrom(
  view: EditorView,
  plain: boolean,
  put: (pictures: readonly Blob[]) => Promise<void>,
): Promise<void> {
  try {
    if (!plain) {
      const [item] = await navigator.clipboard.read();
      if (item?.types.includes("image/png") && !item.types.includes("text/plain"))
        return await put([await item.getType("image/png")]);
      if (item?.types.includes("text/html")) {
        view.pasteHTML(await (await item.getType("text/html")).text());
        return;
      }
    }
    const text = await navigator.clipboard.readText();
    if (plain) view.dispatch(view.state.tr.insertText(text).scrollIntoView());
    else view.pasteText(text);
  } catch {
    // The window may not read the clipboard: the keys of the system still paste.
  }
}
