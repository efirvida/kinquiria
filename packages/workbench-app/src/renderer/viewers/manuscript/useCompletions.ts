import { openCitation, openKqMacro } from "@kinquiria/formats";
import { type RefObject, useCallback, useRef, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import type { IconName } from "../../ui/Icon";
import type { TextEditorHandle } from "../../ui/TextEditor";
import type { HostApi } from "../types";
import { type CiteOption, citeOption } from "./citations";
import { choicesOf, filtered, type PickerKind, type RowView } from "./references";

interface Open {
  /** The macro whose argument is being typed; "cite" for a citation. */
  readonly list: string;
  readonly icon: IconName;
  readonly options: readonly CiteOption[];
  readonly selected: number;
  /** 1-based column where the key being typed starts. */
  readonly column: number;
  readonly top: number;
}

/** What each `kq` macro completes: the types of reference it takes (`kqcaption` takes the title of a figure or of a table). */
const KQ_LISTS: Record<string, readonly PickerKind[]> = {
  kqfigure: ["figure"],
  kqtable: ["table"],
  kqcaption: ["figure", "table"],
  kqvalue: ["value"],
  kqcite: ["passage"],
};
const ICONS: Record<PickerKind, IconName> = {
  figure: "image",
  table: "table",
  value: "list-checks",
  passage: "quote",
};

/** One row of a `kq` list: the id and, at the end, the value or the title; why it cannot go in, for one that cannot. */
const kqOption = (row: RowView): CiteOption => ({
  key: row.key,
  hint: row.reason ?? row.value ?? row.title,
  ...(row.insertion === undefined ? { disabled: true } : {}),
});

/**
 * The list the editor opens while a key is being typed (files-manuscript.html #complete): after `\cite{` it asks the project's
 * libraries (`library.sources`, filtered by what has been typed) and offers their references; Enter or Tab writes the one
 * selected. After `\kqfigure{`, `\kqtable{`, `\kqcaption{`, `\kqvalue{` and `\kqcite{` it offers what the project keeps of that type.
 */
export function useCompletions(host: HostApi, editor: RefObject<TextEditorHandle | null>) {
  const [open, setOpen] = useState<Open>();
  const asked = useRef(0);
  /** The text before the caret that was just written from the list, or that the person closed it on: it does not open again there. */
  const settled = useRef<string>(undefined);
  /** What the project keeps of the macro being typed: read once per list, and filtered here at each key. */
  const held = useRef<{ list: string; rows: Promise<readonly RowView[]> }>(undefined);
  useEvent(
    "files.changed",
    useCallback(() => {
      held.current = undefined;
    }, []),
  );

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
      if (!caret || (!cite && !macro)) {
        held.current = undefined;
        settled.current = undefined;
        return close();
      }
      if (pressed) settled.current = caret.before;
      if (caret.before === settled.current) return close();
      const ask = ++asked.current;
      const show = (list: string, icon: IconName, from: number, options: readonly CiteOption[]) => {
        if (ask !== asked.current) return;
        setOpen(
          options.length === 0
            ? undefined
            : {
                list,
                icon,
                options,
                selected: Math.max(
                  0,
                  options.findIndex((option) => option.disabled !== true),
                ),
                column: from + 1,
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
          .then(({ rows }) => show("cite", "quote", cite.from, rows.map(citeOption)), failed);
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
            macro.from,
            filtered(rows, macro.query).map(kqOption),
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
      if (!open || !caret || !chosen || chosen.disabled) return;
      settled.current = caret.before.slice(0, open.column - 1) + chosen.key;
      close();
      editor.current?.replaceBeforeCaret(open.column, chosen.key);
    },
    [open, editor, close],
  );

  /** Keys the list takes while it is open; the editor leaves them alone. */
  const onKey = useCallback(
    (event: KeyboardEvent): boolean => {
      if (!open || event.ctrlKey || event.metaKey || event.altKey) return false;
      const count = open.options.length;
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

  return { open, refresh, pick, onKey };
}
