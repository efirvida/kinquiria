import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { baseName } from "../../outputs/types";
import { go, goFile, HREF } from "../../route";
import { placeIn, useLooking } from "../../shell/looking";
import { Icon } from "../../ui/Icon";
import type { Caret, TextEditorHandle } from "../../ui/TextEditor";
import { usePublishStatus } from "../../ui/viewStatus";
import type { Draft } from "../agent/AskBox";
import { Dock, type DockTab } from "../analysis/Dock";
import { JobDialog } from "../analysis/JobDialog";
import { Jobs } from "../analysis/Jobs";
import { Notice, type NoticeKind } from "../analysis/Notice";
import { documentPanelId } from "../analysis/OpenTabs";
import { whereMenu, whereNote } from "../analysis/placeMenus";
import { MoreButton, RunSplit, WhereButton } from "../analysis/toolbar";
import { useKernel } from "../analysis/useKernel";
import { useSentAgain } from "../analysis/useSentAgain";
import { Results, Variables } from "../analysis/Variables";
import { idleTime, whereabouts, whereText } from "../notebook/words";
import { blockAt, blockStarts, hasCode, type Lines, nextBlock, selectedLines } from "./blocks";
import { Console } from "./Console";
import { type Entry, plotsIn, runningIn } from "./consoles";
import { ArgumentsDialog, RunsDialog } from "./dialogs";
import { consoleItems, moreMenu, runMenu, type ScriptActions } from "./menus";
import { type RunKey, ScriptEditor } from "./ScriptEditor";
import { ScriptPlots } from "./ScriptPlots";
import type { ScriptSession } from "./useScripts";

/**
 * A script of Analysis (ADR-0073; analysis.html): its text, the console it runs in under it, and the plots and variables of that console
 * in the dock. What runs is what is on disk, so every run saves first.
 */
export function ScriptShell({
  path,
  session,
  tabs,
  fresh,
  goTo,
  onOpen,
  dockTab,
  onDockTab,
  onCreateEnvironment,
}: {
  path: string;
  session: ScriptSession;
  /** The tabs of what is open in the place. */
  tabs: ReactNode;
  /** The script just made, if any: its text is where the person writes. */
  fresh: { current: string | undefined };
  /** The line somebody asked to see. */
  goTo: { readonly line: number } | undefined;
  /** Opens a document of the place in its tab, at a line of it. */
  onOpen(path: string, line?: number): void;
  /** The tab of the dock, which stays from one document to another. */
  dockTab: DockTab;
  onDockTab(tab: DockTab): void;
  onCreateEnvironment(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { documents, consoles, choose } = session;
  const name = baseName(path);
  const { document, error } = documents.state(path);
  const text = document?.text ?? "";

  // The console it runs in, and what is kept for it.
  const kept = useRequest("scripts.read", { path });
  const consoleId = kept.data?.console;
  const [failure, setFailure] = useState<string>();
  const say = useCallback((problem: unknown) => setFailure(messageOf(problem)), []);
  useEffect(() => {
    if (consoleId === undefined) return;
    choose(path, consoleId);
    consoles.load(consoleId).catch(say);
  }, [path, consoleId, choose, consoles, say]);
  const state = consoles.state(consoleId ?? "");
  const { kernel, entries } = state;
  const running = runningIn(state);
  const plots = useMemo(() => plotsIn(state), [state]);
  const shown = useMemo(() => entries.filter((entry) => entry.hidden !== true), [entries]);

  const editor = useRef<TextEditorHandle>(null);
  const [caret, setCaret] = useState<Caret>({ line: 1, column: 1 });
  const { line } = caret;
  useLooking({ file: placeIn(path, caret) });
  const starts = useMemo(() => blockStarts(text), [text]);
  const block = starts.length === 0 ? undefined : blockAt(text, line);
  const lineCount = text.split("\n").length;

  // A new script is empty, and the person is writing in it: Monaco is there a moment after the text.
  const ready = document !== undefined;
  useEffect(() => {
    if (!ready || fresh.current !== path) return;
    fresh.current = undefined;
    const waiting = setInterval(() => {
      if (editor.current === null) return;
      clearInterval(waiting);
      editor.current.focus();
    }, 30);
    return () => clearInterval(waiting);
  }, [ready, path, fresh]);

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

  /** Runs what a key or a menu asked for, seen from the caret. */
  const runPart = (key: RunKey) => {
    const selection = editor.current?.selection();
    if (blocked !== undefined || selection === undefined) return;
    if (key === "selection") {
      const { caret, ...lines } = selectedLines(selection);
      if (hasCode(text, lines)) void run({ lines });
      if (caret && lines.from < lineCount) editor.current?.goToLine(lines.from + 1);
      return;
    }
    const at = selection.to.line;
    const lines = blockAt(text, at);
    if (hasCode(text, lines)) void run({ lines });
    const next = key === "blockAndGoOn" ? nextBlock(text, at) : undefined;
    if (next !== undefined) editor.current?.goToLine(next);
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
  const cleanRun = async () => {
    // With nothing to lose there is nothing to ask.
    const held =
      kernel?.running === true && consoleId !== undefined
        ? await bridge.request("console.variables", { console: consoleId }).catch(() => undefined)
        : { variables: [] };
    if (running.length === 0 && held?.variables.length === 0) await run({ clean: true });
    else control.want("runAll");
  };

  const [jobsStarted, setJobsStarted] = useState(0);
  const [dialog, setDialog] = useState<"arguments" | "runs" | "job">();
  const again = useSentAgain(path, () => setDialog("job"));
  const [draft, setDraft] = useState<Draft>();
  const ask = (task: string | undefined) => {
    onDockTab("agent");
    setDraft({ text: task ?? "" });
  };
  const fix = (entry: Entry) => {
    const other = baseName(entry.path ?? path);
    ask(
      entry.kind === "typed"
        ? t`Fix the error of what I ran in the console.`
        : t`Fix the error of the last run of ${other}.`,
    );
  };

  const use = async (console?: string) => {
    setFailure(undefined);
    try {
      const to = console ?? (await bridge.request("console.create", {})).console;
      await bridge.request("scripts.configure", { path, console: to });
      kept.reload();
    } catch (problem) {
      say(problem);
    }
  };
  const actions: ScriptActions = {
    runFile: () => void run({}),
    runBlock: (goOn) => fromMenu(goOn ? "blockAndGoOn" : "block"),
    runSelection: () => fromMenu("selection"),
    cleanRun: () => void cleanRun(),
    asJob: () => setDialog("job"),
    arguments: () => setDialog("arguments"),
    asNotebook: async () => {
      setFailure(undefined);
      try {
        if (await documents.saved(path))
          onOpen((await bridge.request("scripts.asNotebook", { path })).path);
      } catch (problem) {
        say(problem);
      }
    },
    showInFiles: () => {
      goFile(path);
      go("files");
    },
    runs: () => setDialog("runs"),
  };

  const keys = useRef({ runFile: actions.runFile, blocked });
  keys.current = { runFile: actions.runFile, blocked };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey) {
        if (event.key.toLowerCase() !== "s" || event.defaultPrevented) return;
        event.preventDefault();
        void documents.state(path).document?.save();
      } else if (event.key === "F5" && !event.shiftKey && !event.altKey) {
        // In a browser it would load the page again.
        event.preventDefault();
        if (keys.current.blocked === undefined) keys.current.runFile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [documents, path]);

  // The status bar says only that code runs (ADR-0075).
  const first = running[0];
  const waiting = running.length - 1;
  const what =
    first === undefined ? "" : first.kind === "typed" ? t`The console` : baseName(first.path ?? "");
  const status =
    first === undefined
      ? undefined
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

  const kernelState = whereabouts(kernel, running.length > 0);
  const problem =
    document?.failure ??
    (document === undefined ? undefined : error) ??
    control.failure ??
    failure ??
    kept.error;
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
  const from = block?.from;
  const to = block?.to;
  const about =
    from === undefined || to === undefined ? name : t`Lines ${from} to ${to} of ${name}`;
  return (
    <>
      <main className="main an-main" id={documentPanelId(path)} aria-label={t`Script`}>
        <h1 className="sr-only">{name}</h1>
        {tabs}
        <div className="toolbar" role="toolbar" aria-label={t`Run`}>
          <RunSplit
            label={t`Run`}
            title={t`Run the file (F5)`}
            blocked={blocked}
            items={() => runMenu(actions, blocked, control.blocked)}
            onRun={actions.runFile}
          />
          <button
            className="btn btn-sm btn-ghost btn-icon"
            type="button"
            disabled={running.length === 0}
            aria-label={t`Stop`}
            title={running.length === 0 ? t`Stop: nothing is running` : t`Stop`}
            onClick={stop}
          >
            <Icon name="stop" />
          </button>
          <span className="grow" />
          <WhereButton
            state={kernelState}
            text={whereText(kernel, running.length > 0)}
            items={() =>
              whereMenu({
                note: whereNote(kernel, control.none, true),
                own: consoleItems(
                  kept.data?.consoles ?? [],
                  consoleId,
                  control.none,
                  () => void use(),
                  (console) => void use(console),
                ),
                places: control.places,
                blocked: control.blocked,
                stopped: kernel?.running !== true,
                onRestart: () => control.want("restart"),
                onStop: control.stop,
                onUse: control.use,
              })
            }
          />
          <MoreButton items={() => moreMenu(actions)} />
        </div>
        {notice !== undefined && (
          <Notice
            of="script"
            kind={notice}
            failure={problem}
            idle={idleTime(kernel?.stoppedAfterSeconds ?? 0)}
            busy={document?.saving === true}
            onReload={() => void document?.reload()}
            onOverwrite={() => void document?.save(document.conflict?.revision)}
            onRun={blocked === undefined ? actions.runFile : undefined}
            onCreate={onCreateEnvironment}
          />
        )}
        {document === undefined ? (
          error === undefined ? (
            <p className="empty">
              <Trans>Loading…</Trans>
            </p>
          ) : (
            <p className="empty" role="alert">
              {error}
            </p>
          )
        ) : (
          <div className="an-editor">
            <ScriptEditor
              document={document}
              handle={editor}
              console={consoleId}
              starts={starts}
              block={block}
              goTo={goTo}
              onCaret={setCaret}
              onRun={runPart}
              onAsk={ask}
            />
          </div>
        )}
        <Console
          entries={shown}
          path={path}
          lineCount={lineCount}
          environment={kernel?.environment}
          blocked={consoleId === undefined ? t`Loading…` : control.none}
          onRun={(source) => {
            setFailure(undefined);
            void bridge
              .request("console.run", { console: consoleId ?? "", source })
              .then((answer) => {
                if ("reason" in answer) setFailure(answer.reason);
              }, say);
          }}
          onClear={() =>
            consoleId !== undefined &&
            void bridge.request("console.clear", { console: consoleId }).catch(say)
          }
          onGoTo={(place) => onOpen(place.path, place.line)}
          onFix={fix}
        />
      </main>
      <Dock
        path={path}
        placeholder={t`Ask about this script`}
        about={about}
        subject={`About the script ${path}${from === undefined || to === undefined ? "" : `, lines ${from} to ${to}`}`}
        tab={dockTab}
        onTab={onDockTab}
        draft={draft}
      >
        <Results label={t`Results of the console`}>
          <ScriptPlots key={consoleId ?? ""} plots={plots} script={path} />
          <Variables
            key={`v${consoleId ?? ""}`}
            source={source}
            state={kernelState}
            className={plots.length > 0 ? "an-vars" : undefined}
          />
          <Jobs key={path} path={path} of="script" started={jobsStarted} />
        </Results>
      </Dock>
      {createPortal(
        <>
          {control.dialog}
          {dialog === "arguments" && kept.data !== undefined && (
            <ArgumentsDialog
              path={path}
              kept={kept.data}
              onClose={(saved) => {
                setDialog(undefined);
                if (saved) kept.reload();
              }}
            />
          )}
          {dialog === "job" && (
            <JobDialog
              path={path}
              ready={() => documents.saved(path)}
              again={again.job}
              onClose={(started) => {
                setDialog(undefined);
                again.clear();
                if (!started) return;
                setJobsStarted((many) => many + 1);
                onDockTab("results");
              }}
            />
          )}
          {dialog === "runs" && <RunsDialog path={path} onClose={() => setDialog(undefined)} />}
        </>,
        window.document.body,
      )}
    </>
  );
}
