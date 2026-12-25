import { openCitation, openKqMacro } from "@kinquiria/formats";
import { type RefObject, useCallback, useRef, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import type { IconName } from "../../ui/Icon";
import type { TextEditorHandle } from "../../ui/TextEditor";
import type { HostApi } from "../types";
import { type CiteOption, citeOption } from "./citations";
import type { InsertKind } from "./InsertDialog";
import { windowsFor } from "./insertKinds";
import { choicesOf, filtered, type ListedKind, type PickerKind, type RowView } from "./references";
import { typedCommand } from "./typedCommand";

interface Open {
  /** The macro whose argument is being typed; "cite" for a citation. */
  readonly list: string;
  readonly icon: IconName;
  readonly options: readonly CiteOption[];
  /** The last rows: each opens the window of Insert, to search and to look at what is chosen. */
  readonly windows: readonly InsertKind[];
  /** Counts the options and, after them, the windows. */
  readonly selected: number;
  /** 1-based column where the key being typed starts, and what has been typed of it. */
  readonly column: number;
  readonly query: string;
  readonly top: number;
}

/** What each `kq` macro completes: the types of reference it takes (`kqcaption` takes the title of a figure or of a table). */
const KQ_LISTS: Record<string, readonly ListedKind[]> = {
  kqfigure: ["figure"],
  kqtable: ["table"],
  kqcaption: ["figure", "table"],
  kqvalue: ["value"],
  kqcite: ["passage"],
  kqnote: ["note"],
};
const ICONS: Record<ListedKind, IconName> = {
  figure: "image",
  table: "table",
  value: "list-checks",
  passage: "text-quote",
  note: "file-text",
};

/** One row of a `kq` list: the id and, at the end, the value or the title; why it cannot go in, for one that cannot. */
const kqOption = (row: RowView): CiteOption => ({
  key: row.key,
  // The name of a number of a table says nothing: what it is of does.
  hint:
    row.reason ??
    (row.value === undefined || row.title === row.key
      ? (row.value ?? row.title)
      : `${row.value} · ${row.title}`),
  ...(row.insertion === undefined ? { disabled: true } : {}),
});

/** What the window of Insert takes the place of. */
export interface Typed {
  /** How many characters before the caret. */
  readonly length: number;
  /** What was typed of a name inside a command that is already there; absent when the command itself was being typed. */
  readonly name?: string;
}

/**
 * The list the editor opens while a key is being typed (files-manuscript.html #complete): after `\cite{` it asks the project's
 * libraries (`library.sources`, filtered by what has been typed) and offers their references; Enter or Tab writes the one
 * selected. Its last row opens the window of Insert, where the reference is searched and looked at. After `\kqfigure{`, `\kqtable{`, `\kqcaption{`, `\kqvalue{` and `\kqcite{` it offers what the project keeps of that type.
 * After `\\` alone, or the first letters of a name, it offers what only this application can put in.
 */
export function useCompletions(
  host: HostApi,
  editor: RefObject<TextEditorHandle | null>,
  onWindow: (kind: InsertKind, typed: Typed) => void,
) {
  const [open, setOpen] = useState<Open>();
  const asked = useRef(0);
  /** The text before the caret that was just written from the list, or that the person closed it on: it does not open again there. */
  const settled = useRef<string>(undefined);
  /** What the project keeps of the macro being typed: read once per list, and filtered here at each key. */
  const held = useRef<{ list: string; rows: Promise<readonly RowView[]> }>(undefined);
  const forget = useCallback(() => {
    held.current = undefined;
  }, []);
  useEvent("files.changed", forget);
  useEvent("ledger.changed", forget);

  const close = useCallback(() => {
    asked.current++;
    setOpen(undefined);
  }, []);

  /**
   * Looks at the caret and opens, updates or closes the list; the editor calls it on every move of the caret. A press on a key
   * shows what it stands for: it opens no list.
   */
  const refresh = useCallback(
    (pressed?: boolean) => {
      const caret = editor.current?.caret();
      const cite = caret && openCitation(caret.before);
      const macro = caret && !cite ? openKqMacro(caret.before) : undefined;
      const command =
        caret && !cite && !macro ? typedCommand(caret.before, caret.after) : undefined;
      const named = command === undefined ? [] : windowsFor(command);
      if (caret && command !== undefined && named.length > 0 && !pressed) {
        if (caret.before === settled.current) return close();
        asked.current++;
        setOpen({
          list: "insert",
          icon: "plus",
          options: [],
          windows: named,
          selected: 0,
          column: caret.column - command.length - 1,
          query: command,
          top: caret.top,
        });
        return;
      }
      if (!caret || (!cite && !macro)) {
        held.current = undefined;
        settled.current = undefined;
        return close();
      }
      if (pressed) settled.current = caret.before;
      if (caret.before === settled.current) return close();
      const ask = ++asked.current;
      const { from, query } = cite ?? macro ?? { from: 0, query: "" };
      const show = (
        list: string,
        icon: IconName,
        options: readonly CiteOption[],
        windows: readonly InsertKind[],
      ) => {
        if (ask !== asked.current) return;
        const first = options.findIndex((option) => option.disabled !== true);
        setOpen(
          options.length + windows.length === 0
            ? undefined
            : {
                list,
                icon,
                options,
                windows,
                selected: first < 0 ? options.length : first,
                column: from + 1,
                query,
                top: caret.top,
              },
        );
      };
      const failed = () => {
        held.current = undefined;
        if (ask === asked.current) setOpen(undefined);
      };
      if (cite) {
        host
          .request("library.sources", { filter: cite.query, limit: 8 })
          .then(({ rows }) => show("cite", "quote", rows.map(citeOption), ["citation"]), failed);
        return;
      }
      if (!macro) return;
      const kinds = KQ_LISTS[macro.macro] ?? [];
      if (held.current?.list !== macro.macro)
        held.current = {
          list: macro.macro,
          rows: Promise.all(
            kinds.map((type) => host.request("manuscript.references", { type }).then(choicesOf)),
          ).then((lists) => lists.flat()),
        };
      held.current.rows.then(
        (rows) =>
          show(
            macro.macro,
            ICONS[kinds[0] ?? "figure"],
            filtered(rows, macro.query).map(kqOption),
            // A caption is of a figure or of a table: there is not one window for both. A note has none.
            kinds.length === 1 ? kinds.filter((kind): kind is PickerKind => kind !== "note") : [],
          ),
        failed,
      );
    },
    [host, editor, close],
  );

  const pick = useCallback(
    (index: number) => {
      const chosen = open?.options[index];
      const caret = editor.current?.caret();
      const window = open?.windows[index - open.options.length];
      // The answer to the last key may be on its way: the list is still that of the text before it.
      const typed = open && caret?.before.slice(open.column - 1).trimStart();
      if (open && caret && window) {
        settled.current = caret.before;
        close();
        onWindow(window, {
          length: caret.column - open.column,
          ...(open.list === "insert" ? {} : { name: typed ?? open.query }),
        });
        return;
      }
      // A key chosen for other words than those typed would cite another work.
      if (!open || !caret || !chosen || chosen.disabled || typed !== open.query) return;
      settled.current = caret.before.slice(0, open.column - 1) + chosen.key;
      close();
      editor.current?.replaceBeforeCaret(open.column, chosen.key);
    },
    [open, editor, close, onWindow],
  );

  /** Keys the list takes while it is open; the editor leaves them alone. */
  const onKey = useCallback(
    (event: KeyboardEvent): boolean => {
      if (!open || event.ctrlKey || event.metaKey || event.altKey) return false;
      const count = open.options.length + open.windows.length;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const way = event.key === "ArrowDown" ? 1 : -1;
        // A row of a `kq` list that cannot be inserted is passed over.
        let next = open.selected;
        for (let tries = 0; tries < count; tries++) {
          next = (next + way + count) % count;
          if (open.options[next]?.disabled !== true) break;
        }
        setOpen({ ...open, selected: next });
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        pick(open.selected);
        return true;
      }
      if (event.key === "Escape") {
        settled.current = editor.current?.caret()?.before;
        close();
        return true;
      }
      return false;
    },
    [open, pick, editor, close],
  );

  /** What was just written from the window is not completed again. */
  const settle = useCallback(() => {
    settled.current = editor.current?.caret()?.before;
    close();
  }, [editor, close]);

  return { open, refresh, pick, onKey, settle };
}
