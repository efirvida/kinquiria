import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { baseName } from "../../outputs/types";
import { HREF } from "../../route";
import type { Caret, TextEditorHandle } from "../../ui/TextEditor";
import { usePublishStatus } from "../../ui/viewStatus";
import { type Fresh, writesElsewhere } from "../analysis/fresh";
import type { NoticeKind } from "../analysis/Notice";
import { useKernel } from "../analysis/useKernel";
import type { DocumentStore } from "../files/documents";
import { waitsIn, whereabouts } from "../notebook/words";
import { blockAt, blockStarts, hasCode, type Lines, nextBlock, selectedLines } from "./blocks";
import { type ConsoleStore, type Entry, type Plot, plotsIn, runningIn } from "./consoles";
import type { RunKey } from "./ScriptEditor";

/** What ran in the console. */
interface Ran {
  /** First the one that has the kernel, and then those that wait for it. */
  readonly running: readonly Entry[];
  /** Without what was cleared, which keeps its plots. */
  readonly shown: readonly Entry[];
  readonly plots: readonly Plot[];
}

/**
 * A script and the console that it runs in, wherever the two are (the project, or a folder of another computer): its blocks, what runs
 * them, the kernel, and what is wrong now. What runs is what is on disk, so every run saves first.
 */
export function useScriptRuns({
  path,
  documents,
  consoles,
  consoleId,
  other,
  ready,
}: {
  path: string;
  documents: DocumentStore;
  consoles: ConsoleStore;
  /** Unknown until it was read. */
  consoleId: string | undefined;
  /** What else went wrong, from who shows the script. */
  other?: string | undefined;
  /** Asked before what a key, a menu or the console runs: with false, nothing does. */
  ready?: (() => Promise<boolean>) | undefined;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [failure, setFailure] = useState<string>();
  const say = useCallback((problem: unknown) => setFailure(messageOf(problem)), []);
  const { document, error } = documents.state(path);
  const text = document?.text ?? "";
  const asks = useRef(ready);
  asks.current = ready;
  useEffect(() => {
    if (consoleId !== undefined) consoles.load(consoleId).catch(say);
  }, [consoleId, consoles, say]);
  const state = consoles.state(consoleId ?? "");
  const { kernel, entries } = state;
  const running = runningIn(state);
  const plots = useMemo(() => plotsIn(state), [state]);
  const shown = useMemo(() => entries.filter((entry) => entry.hidden !== true), [entries]);

  const editor = useRef<TextEditorHandle>(null);
  const [caret, setCaret] = useState<Caret>({ line: 1, column: 1 });
  const { line } = caret;
  const starts = useMemo(() => blockStarts(text), [text]);
  const block = starts.length === 0 ? undefined : blockAt(text, line);
  const lineCount = text.split("\n").length;

  /** Saves and then runs; what cannot be saved does not run, and the line above the text says why. */
  const run = useCallback(
    async (what: { lines?: Lines & { columns?: Lines }; clean?: boolean }) => {
      setFailure(undefined);
      try {
        if (!(await documents.saved(path))) return;
        const answer = await bridge.request("scripts.run", { path, ...what });
        if ("reason" in answer) setFailure(answer.reason);
      } catch (problem) {
        say(problem);
      }
    },
    [bridge, documents, path, say],
  );

  const source = useMemo(
    () => (consoleId === undefined ? undefined : { console: consoleId }),
    [consoleId],
  );
  const control = useKernel({
    source,
    kernel,
    running: running.length > 0,
    go: async (then, restart) => {
      // A clean run starts the kernel again itself, so that its record says it was clean.
      if (then === "runAll") await run({ clean: true });
      else await restart();
    },
  });
  const blocked =
    control.none ??
    (document?.conflict !== undefined
      ? t`The file changed outside the application`
      : document?.text === undefined
        ? t`This file cannot run`
        : undefined);

  /** Runs what a key or a menu asked for, seen from the caret, which goes on only when it runs. */
  const runPart = (key: RunKey) => {
    const selection = editor.current?.selection();
    if (blocked !== undefined || selection === undefined) return;
    const at = selection.to.line;
    const { caret: only, ...selected } = selectedLines(selection);
    const lines = key === "selection" ? selected : blockAt(text, at);
    const next =
      key === "blockAndGoOn"
        ? nextBlock(text, at)
        : key === "selection" && only && lines.from < lineCount
          ? lines.from + 1
          : undefined;
    const go = () => {
      if (hasCode(text, lines)) void run({ lines });
      if (next !== undefined) editor.current?.goToLine(next);
    };
    if (asks.current === undefined) go();
    else asks.current().then((yes) => yes && go(), say);
  };
  /** From a menu: the text takes the focus back, and with it the caret. */
  const fromMenu = (key: RunKey) => {
    editor.current?.focus();
    runPart(key);
  };
  const stop = () => {
    for (const { runId } of running)
      if (runId !== undefined) void bridge.request("console.cancel", { runId }).catch(say);
  };
  const kernelState = whereabouts(kernel, running.length > 0);
  const computer = kernel?.computer;
  // The status bar says only that code runs (ADR-0075).
  const first = running[0];
  const waiting = running.length - 1;
  const what =
    first === undefined ? "" : first.kind === "typed" ? t`The console` : baseName(first.path ?? "");
  const status =
    first === undefined
      ? undefined
      : kernelState === "waiting" && computer !== undefined
        ? waitsIn(computer, kernel?.waitsFor)
        : waiting === 0
          ? t`${what} is running`
          : plural(waiting, {
              one: `${what} is running, # is waiting`,
              other: `${what} is running, # are waiting`,
            });
  usePublishStatus(
    status === undefined
      ? { items: [], end: [] }
      : { items: [{ icon: "clock", text: status, title: status, href: HREF.notebook }], end: [] },
    status ?? "",
  );

  const problem =
    document?.failure ??
    (document === undefined ? undefined : error) ??
    control.failure ??
    failure ??
    other;
  const notice: NoticeKind | undefined =
    problem !== undefined
      ? "failure"
      : document?.conflict !== undefined
        ? "conflict"
        : kernel?.needsEnvironment === true
          ? "no-environment"
          : kernel?.stoppedAfterSeconds !== undefined && kernelState === "stopped"
            ? "stopped"
            : undefined;
  /** Monaco is there a moment after the text; the answer gives it up. */
  const focusSoon = useCallback((made: Fresh) => {
    const waiting = setInterval(() => {
      if (editor.current === null) return;
      clearInterval(waiting);
      if (!writesElsewhere(made)) editor.current.focus();
    }, 30);
    return () => clearInterval(waiting);
  }, []);

  /** Runs what was typed in the console. */
  const type = async (typed: string) => {
    setFailure(undefined);
    try {
      if (consoleId === undefined || (await asks.current?.()) === false) return;
      const answer = await bridge.request("console.run", { console: consoleId, source: typed });
      if ("reason" in answer) setFailure(answer.reason);
    } catch (problem) {
      say(problem);
    }
  };
  const clear = () => {
    if (consoleId !== undefined)
      void bridge.request("console.clear", { console: consoleId }).catch(say);
  };
  const ran: Ran = { running, shown, plots };
  return {
    document,
    error,
    failure: { say, clear: () => setFailure(undefined) },
    problem,
    notice,
    kernel,
    kernelState,
    control,
    source,
    ran,
    editor,
    focusSoon,
    caret,
    setCaret,
    starts,
    block,
    lineCount,
    blocked,
    run,
    runPart,
    fromMenu,
    stop,
    type,
    clear,
  };
}
