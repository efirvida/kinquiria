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
import { idleTime, whereText } from "../notebook/words";
import { blockAt, blockStarts, hasCode, type Lines, nextBlock, selectedLines } from "./blocks";
import { Console } from "./Console";
import { type Entry, plotsIn, runningIn } from "./consoles";
import { ArgumentsDialog, RunsDialog } from "./dialogs";
import { consoleItems, moreMenu, runMenu, type ScriptActions } from "./menus";
import { type RunKey, ScriptEditor } from "./ScriptEditor";
import { ScriptPlots } from "./ScriptPlots";
import { useScriptRuns } from "./useScriptRuns";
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

  // The console it runs in, and what is kept for it.
  const kept = useRequest("scripts.read", { path });
  const consoleId = kept.data?.console;
  useEffect(() => {
    if (consoleId !== undefined) choose(path, consoleId);
  }, [path, consoleId, choose]);
  const runs = useScriptRuns({ path, documents, consoles, consoleId, other: kept.error });
  const { document, error, failure, kernel, control, block, blocked, run, editor } = runs;
  const { running, shown, plots } = runs.ran;
  const { focusSoon } = runs;
  const { say } = failure;
  const ready = document !== undefined;
  useEffect(() => {
    if (!ready || fresh.current !== path) return;
    fresh.current = undefined;
    return focusSoon();
  }, [ready, path, fresh, focusSoon]);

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
    failure.clear();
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
    runBlock: (goOn) => runs.fromMenu(goOn ? "blockAndGoOn" : "block"),
    runSelection: () => runs.fromMenu("selection"),
    cleanRun: () => void cleanRun(),
    asJob: () => setDialog("job"),
    arguments: () => setDialog("arguments"),
    asNotebook: async () => {
      failure.clear();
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
            onClick={runs.stop}
          >
            <Icon name="stop" />
          </button>
          <span className="grow" />
          <WhereButton
            state={runs.kernelState}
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
        {runs.notice !== undefined && (
          <Notice
            of="script"
            kind={runs.notice}
            failure={runs.problem}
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
              starts={runs.starts}
              block={block}
              goTo={goTo}
              onCaret={runs.setCaret}
              onRun={runs.runPart}
              onAsk={ask}
            />
          </div>
        )}
        <Console
          entries={shown}
          path={path}
          lineCount={runs.lineCount}
          environment={kernel?.environment}
          blocked={consoleId === undefined ? t`Loading…` : control.none}
          onRun={(source) => void runs.type(source)}
          onClear={runs.clear}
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
            source={runs.source}
            state={runs.kernelState}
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
