import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import type { TextEditorHandle } from "../../ui/TextEditor";
import type { DocumentHandle, HostApi } from "../types";
import { type CiteOption, citeContext, citeOption } from "./citations";
import type { OutlineItem, Proposal } from "./types";

/** The open file's agent proposals, read again whenever the file's revision moves (a save, an outside change, an accepted proposal). */
export function useProposals(host: HostApi, path: string, revision: string) {
  const [state, setState] = useState<{
    proposals?: readonly Proposal[];
    error?: string;
  }>({});
  const [again, setAgain] = useState(0);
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

interface Open {
  readonly options: readonly CiteOption[];
  readonly selected: number;
  /** 1-based column where the key being typed starts. */
  readonly column: number;
  readonly left: number;
  readonly top: number;
}

/**
 * The citation list of the editor (files-manuscript.html #complete): after `\cite{` it asks the project's libraries
 * (`library.sources`, filtered by what has been typed) and offers their references; Enter or Tab writes the one selected.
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
      if (!open || !chosen) return;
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
        const step = event.key === "ArrowDown" ? 1 : count - 1;
        setOpen({ ...open, selected: (open.selected + step) % count });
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
