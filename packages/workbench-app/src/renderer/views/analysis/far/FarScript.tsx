import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { baseName } from "../../../outputs/types";
import { Icon } from "../../../ui/Icon";
import { tipNow } from "../../../ui/own-keys";
import { idleTime, whereText } from "../../notebook/words";
import { Console } from "../../scripts/Console";
import { farRunMenu } from "../../scripts/menus";
import { ScriptEditor } from "../../scripts/ScriptEditor";
import { ScriptPlots } from "../../scripts/ScriptPlots";
import { useAskAgent } from "../../scripts/useAskAgent";
import { useScriptRuns } from "../../scripts/useScriptRuns";
import { Dock, type DockTab } from "../Dock";
import { Notice } from "../Notice";
import { farWhereMenu } from "../placeMenus";
import { RunSplit, WhereButton } from "../toolbar";
import { Results, Variables } from "../Variables";
import { type Elsewhere, FarNotice, useFarKernel } from "./FarKernel";
import { inWords } from "./far-bridge";
import type { FarSession } from "./useFarFolders";

/** The one that every script of the folder runs in: each kernel takes a place of the queue. */
const CONSOLE = "1";

/**
 * A script of Python in a folder of another computer (analysis.html#far): the file is run as a program of there, and its blocks in a
 * session of Python that stays, with its console under the text and what it holds in the dock.
 */
export function FarScript({
  path,
  session,
  elsewhere,
  tabs,
  dockTab,
  onDockTab,
  program,
  onBlock,
  under,
}: {
  path: string;
  session: FarSession;
  elsewhere: Omit<Elsewhere, "under">;
  /** The tabs of what is open, and what was said of the folder. */
  tabs: ReactNode;
  dockTab: DockTab;
  onDockTab(tab: DockTab): void;
  /** The file as a program of there. */
  program: { readonly blocked: string | undefined; run(): void; runWith(): void };
  /** Something runs in the console: it comes to the front. */
  onBlock(): void;
  /** What is under the text, with the console in it. */
  under(console: ReactNode): ReactNode;
}) {
  const { t } = useLingui();
  const { documents, consoles } = session;
  useSyncExternalStore(consoles.subscribe, consoles.snapshot);
  const { kernel } = consoles.state(CONSOLE);
  const known = useCallback(() => consoles.refreshKernel(CONSOLE), [consoles]);
  const far = useFarKernel(elsewhere, kernel, known);
  const runs = useScriptRuns({ path, documents, consoles, consoleId: CONSOLE, ready: far.ready });
  const { control, blocked, block } = runs;
  const { running, shown, plots } = runs.ran;

  const agent = useAskAgent(path, onDockTab);

  const name = baseName(path);
  const inFront = <A extends unknown[]>(act: (...args: A) => void) => {
    return (...args: A) => {
      onBlock();
      act(...args);
    };
  };
  const { computer } = elsewhere.folder;
  const from = block?.from;
  const to = block?.to;
  return (
    <>
      <main className="main an-main" id={elsewhere.panel} aria-label={t`Script`}>
        <h1 className="sr-only">{name}</h1>
        {tabs}
        <div className="toolbar" role="toolbar" aria-label={t`Run`}>
          <RunSplit
            label={t`Run`}
            title={tipNow(t`Run it on ${computer} (F5)`)}
            blocked={program.blocked}
            items={() =>
              farRunMenu(
                {
                  runFile: program.run,
                  runWith: program.runWith,
                  runBlock: inFront((goOn) => runs.fromMenu(goOn ? "blockAndGoOn" : "block")),
                  runSelection: inFront(() => runs.fromMenu("selection")),
                },
                { file: program.blocked, block: blocked },
              )
            }
            onRun={program.run}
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
          {kernel !== undefined && (
            <WhereButton
              state={runs.kernelState}
              text={whereText(kernel, running.length > 0)}
              items={() =>
                farWhereMenu({
                  kernel,
                  own: [],
                  blocked: control.blocked,
                  onRestart: () => control.want("restart"),
                  onStop: control.stop,
                  onAsks: far.change,
                })
              }
            />
          )}
        </div>
        {kernel !== undefined && runs.notice === undefined && (
          <FarNotice
            of="script"
            kernel={kernel}
            onStop={control.stopNow}
            onTerminal={elsewhere.onTerminal}
          />
        )}
        {runs.notice !== undefined && (
          <Notice
            of="script"
            kind={runs.notice}
            failure={runs.problem}
            idle={idleTime(kernel?.stoppedAfterSeconds ?? 0)}
            busy={runs.document?.saving === true}
            onReload={() => void runs.document?.reload()}
            onOverwrite={() => void runs.document?.save(runs.document.conflict?.revision)}
            onRun={undefined}
            onCreate={() => undefined}
          />
        )}
        {runs.document !== undefined && (
          <div className="an-editor">
            <ScriptEditor
              document={runs.document}
              handle={runs.editor}
              console={CONSOLE}
              starts={runs.starts}
              block={block}
              goTo={undefined}
              onCaret={runs.setCaret}
              onRun={inFront(runs.runPart)}
              onAsk={agent.ask}
            />
          </div>
        )}
        {under(
          <Console
            entries={shown}
            path={path}
            lineCount={runs.lineCount}
            environment={undefined}
            blocked={control.none}
            onRun={(typed) => void runs.type(typed)}
            onClear={runs.clear}
            onGoTo={(place) => {
              session.open(place.path);
              if (place.path === path) runs.editor.current?.goToLine(place.line);
            }}
            onFix={agent.fix}
          />,
        )}
      </main>
      <Dock
        bridge={elsewhere.project}
        path={path}
        placeholder={t`Ask about this script`}
        about={from === undefined || to === undefined ? name : t`Lines ${from} to ${to} of ${name}`}
        subject={`About the script ${path}${from === undefined || to === undefined ? "" : `, lines ${from} to ${to}`},${inWords(elsewhere.folder)}`}
        tab={dockTab}
        onTab={onDockTab}
        draft={agent.draft}
      >
        <Results label={t`Results of the console`}>
          <ScriptPlots plots={plots} script={path} />
          <Variables
            source={runs.source}
            state={runs.kernelState}
            className={plots.length > 0 ? "an-vars" : undefined}
          />
        </Results>
      </Dock>
      {createPortal(
        <>
          {control.dialog}
          {far.dialog}
        </>,
        window.document.body,
      )}
    </>
  );
}
