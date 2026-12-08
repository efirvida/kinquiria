import { openKqMacro } from "@kinquiria/formats";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { messageOf } from "../../bridge/refusal";
import type { TextEditorHandle } from "../../ui/TextEditor";
import type { DocumentHandle, HostApi } from "../types";
import { type CiteOption, citeContext, citeOption } from "./citations";
import { filtered, type PickerKind, pickerOf, type RowView } from "./references";
import type { OutlineItem, Proposal } from "./types";

/** The open file's agent proposals, read again whenever the file's revision moves (a save, an outside change, an accepted proposal) and when the server says a file changed (a new proposal). */
export function useProposals(host: HostApi, path: string, revision: string) {
  const [state, setState] = useState<{
    proposals?: readonly Proposal[];
    error?: string;
  }>({});
  const [again, setAgain] = useState(0);
  // An agent proposes while the file is open: a proposal is a file of the project, and the server announces files that change.
  useEvent("files.changed", () => setAgain((n) => n + 1));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` and `again` are what make the list stale.
  useEffect(() => {
    let current = true;
    host.request("manuscript.proposals", { path }).then(
      (result) => current && setState({ proposals: result.proposals }),
      (error: unknown) => current && setState({ error: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, revision, again]);
  return { ...state, reload: useCallback(() => setAgain((n) => n + 1), []) };
}

/**
 * The outline of the open file: what the server read with it, and again after a save (the buffer's own revision moves, and
 * the facts of an own save are not refreshed by the host).
 */
export function useOutline(host: HostApi, document: DocumentHandle): readonly OutlineItem[] {
  const first = document.read.format === "latex" ? document.read.facts.outline : [];
  const [outline, setOutline] = useState<readonly OutlineItem[]>(first);
  const seen = useRef(document.revision);
  const { path, revision } = document;
  useEffect(() => {
    if (seen.current === revision) return;
    seen.current = revision;
    host.request("files.read2", { path }).then(
      (read) => read.format === "latex" && setOutline(read.facts.outline),
      () => undefined,
    );
  }, [host, path, revision]);
  return outline;
}

/** The list a `kq` macro opens: what it is called, and the icon of each row. */
export interface KqList {
  readonly label: string;
  readonly icon: "image" | "table" | "list-checks" | "quote";
}

interface Open {
  readonly kq?: KqList;
  readonly options: readonly CiteOption[];
  readonly selected: number;
  /** 1-based column where the key being typed starts. */
  readonly column: number;
  readonly left: number;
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
const LISTS: Record<PickerKind, string> = {
  figure: "Kept figures of the project",
  table: "Kept tables of the project",
  value: "Admitted values of the ledger",
  passage: "Kept passages of the project",
};
const ICONS: Record<PickerKind, KqList["icon"]> = {
  figure: "image",
  table: "table",
  value: "list-checks",
  passage: "quote",
};

/** One row of a `kq` list as the popup draws it: the id and, at the end, the title, the value or the quote; else the state. */
function kqOption(row: RowView): CiteOption {
  const more = row.meta.map((part) => (typeof part === "string" ? part : part.code)).join("");
  const hint = !row.insertable
    ? row.chip.text
    : (row.value ?? (row.title.kind === "quote" ? row.title.text : row.title.text));
  return {
    key: row.key,
    hint,
    title: more.replace(/ · $/, ""),
    ...(row.insertable ? {} : { disabled: true }),
  };
}

/**
 * The citation list of the editor (files-manuscript.html #complete): after `\cite{` it asks the project's libraries
 * (`library.sources`, filtered by what has been typed) and offers their references; Enter or Tab writes the one selected. After
 * `\kqfigure{`, `\kqtable{`, `\kqcaption{`, `\kqvalue{` and `\kqcite{` the same list offers the project's references of that type.
 */
export function useCitations(host: HostApi, editor: RefObject<TextEditorHandle | null>) {
  const [open, setOpen] = useState<Open>();
  const asked = useRef(0);
  const quiet = useRef(false);

  /** Looks at the caret and opens, updates or closes the list; the editor calls it on every move of the caret. */
  const refresh = useCallback(() => {
    if (quiet.current) {
      quiet.current = false;
      return;
    }
    const caret = editor.current?.caret();
    const context = caret && citeContext(caret.before);
    const ask = ++asked.current;
    const macro = caret && !context ? openKqMacro(caret.before) : undefined;
    if (caret && macro) {
      const kinds = KQ_LISTS[macro.macro] ?? [];
      Promise.all(kinds.map((kind) => host.request("manuscript.references", { type: kind }))).then(
        (results) => {
          if (ask !== asked.current) return;
          const views = results.map(pickerOf);
          const rows = filtered(
            views.flatMap((view) => view.rows),
            macro.query,
          );
          setOpen(
            rows.length === 0
              ? undefined
              : {
                  kq: { label: LISTS[kinds[0] as PickerKind], icon: ICONS[kinds[0] as PickerKind] },
                  options: rows.map(kqOption),
                  selected: Math.max(
                    0,
                    rows.findIndex((row) => row.insertable),
                  ),
                  column: macro.from + 1,
                  left: caret.left,
                  top: caret.top,
                },
          );
        },
        () => ask === asked.current && setOpen(undefined),
      );
      return;
    }
    if (!caret || !context) {
      setOpen(undefined);
      return;
    }
    host.request("library.sources", { filter: context.query, limit: 8 }).then(
      ({ rows }) => {
        if (ask !== asked.current) return;
        const options = rows.map((row) => citeOption(row));
        setOpen(
          options.length === 0
            ? undefined
            : {
                options,
                selected: 0,
                column: context.from + 1,
                left: caret.left,
                top: caret.top,
              },
        );
      },
      () => ask === asked.current && setOpen(undefined),
    );
  }, [host, editor]);

  const pick = useCallback(
    (index: number) => {
      const chosen = open?.options[index];
      if (!open || !chosen || chosen.disabled) return;
      asked.current++;
      quiet.current = true;
      setOpen(undefined);
      editor.current?.replaceBeforeCaret(open.column, chosen.key);
    },
    [open, editor],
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
        asked.current++;
        setOpen(undefined);
        return true;
      }
      return false;
    },
    [open, pick],
  );

  return { open, refresh, pick, onKey };
}
