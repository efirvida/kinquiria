import { type RefObject, useCallback, useMemo, useRef, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { openPage } from "../../bridge/native";
import type { Caret, TextEditorHandle } from "../../ui/TextEditor";
import { TextBody } from "../../viewers/shared/text/TextBody";
import type { DocumentHandle, TextHost } from "../../viewers/types";
import { FnHelp } from "../notebook/FnHelp";
import { editorCompletions } from "../notebook/python";
import { useNameHelp } from "../notebook/useNameHelp";
import type { Lines } from "./blocks";

/** The keys that run code in the text: what each one asks for, as Spyder has them (ADR-0073 decision 3). */
export type RunKey = "block" | "blockAndGoOn" | "selection";

const runKeyOf = (event: KeyboardEvent): RunKey | undefined => {
  if (event.altKey) return undefined;
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.shiftKey) return "block";
  if (event.key === "Enter" && event.shiftKey && !event.ctrlKey && !event.metaKey)
    return "blockAndGoOn";
  return event.key === "F9" && !event.shiftKey && !event.ctrlKey ? "selection" : undefined;
};

/**
 * The text of a script: the editor of Files over the same buffer, which also knows the blocks and the kernel of the console. The kernel
 * completes names (Tab, and as the person types) and says what a name is (Shift+Tab), as in a cell of a notebook.
 */
export function ScriptEditor({
  document,
  handle,
  console,
  starts,
  block,
  goTo,
  onCaret,
  onRun,
  onAsk,
}: {
  document: DocumentHandle;
  handle: RefObject<TextEditorHandle | null>;
  /** The console whose kernel is asked about names. */
  console: string | undefined;
  /** The lines that begin a block, and the block the caret is in. */
  starts: readonly number[];
  block: Lines | undefined;
  goTo: { readonly line: number } | undefined;
  /** The caret is in this line now. */
  onCaret(caret: Caret): void;
  onRun(key: RunKey): void;
  /** Asks the agent about the script, or about a part of it; nothing where it does not work. */
  onAsk?: (task: string | undefined, selection?: string) => void;
}) {
  const bridge = useBridge();
  const latest = useRef({ onCaret, onRun, onAsk, text: document.text ?? "" });
  latest.current = { onCaret, onRun, onAsk, text: document.text ?? "" };

  const { helping, onKey: helpKey } = useNameHelp(
    handle,
    console === undefined
      ? undefined
      : async (cursor) => {
          const answer = await bridge.request("console.help", {
            console,
            source: latest.current.text,
            cursor,
          });
          return answer.busy === true ? undefined : answer;
        },
  );
  /** Where the help opens: under the caret it was asked at. */
  const [at, setAt] = useState<{ left: number; top: number }>();
  const onKey = useCallback(
    (event: KeyboardEvent) => {
      const caret = handle.current?.caret();
      if (helpKey(event)) {
        if (caret !== undefined && event.key === "Tab") setAt({ left: caret.left, top: caret.top });
        return true;
      }
      const run = runKeyOf(event);
      if (run === undefined) return false;
      latest.current.onRun(run);
      return true;
    },
    [handle, helpKey],
  );
  const complete = useCallback(
    async (source: string, cursor: number) => {
      if (console === undefined) return undefined;
      const answer = await bridge.request("console.complete", { console, source, cursor });
      return answer.busy === true ? undefined : editorCompletions(answer);
    },
    [bridge, console],
  );
  // The parts of the page that Files gives to the kind and the menu of a file are not here: only the caret and the agent are used.
  const host = useMemo<TextHost>(
    () => ({
      contribute: () => () => undefined,
      request: (method, params) => bridge.request(method, params),
      publishSelection: (selection) => selection !== undefined && latest.current.onCaret(selection),
      ask: (task, selection) => {
        latest.current.onAsk?.(task, selection);
        return Promise.resolve(latest.current.onAsk !== undefined);
      },
      openInSystem: undefined,
      openPage: (url) => openPage(bridge, url),
    }),
    [bridge],
  );
  const lines = [
    ...starts.map((line) => ({ from: line, to: line, className: "an-cell-start" })),
    ...(block === undefined ? [] : [{ ...block, className: "an-is-cell" }]),
  ];
  return (
    <TextBody
      document={document}
      host={host}
      goTo={goTo}
      code={{
        handle,
        onKey,
        complete,
        lines,
        over: helping !== undefined && (
          <div className="an-help" ref={(node) => place(node, at)}>
            <FnHelp help={helping.help} all={helping.all} />
          </div>
        ),
      }}
    />
  );
}

/** Puts the help under the caret, in the box of the editor. */
function place(node: HTMLDivElement | null, at: { left: number; top: number } | undefined): void {
  if (node === null || at === undefined) return;
  const room = (node.parentElement?.clientWidth ?? 0) - 500;
  node.style.left = `${Math.max(8, Math.min(at.left, room))}px`;
  node.style.top = `${at.top}px`;
}
