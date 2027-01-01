import { useLingui } from "@lingui/react/macro";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import type { NotebookFile } from "../../outputs/types";
import { go, goFile } from "../../route";
import { Empty } from "../../ui/Empty";
import { useDockDefault } from "../../ui/panels";
import { baseName, dirName } from "../../ui/paths";
import { unsavedGuard } from "../../unsaved";
import { checkRename, reasonOf } from "../files/newEntry";
import { filesUnsaved } from "../files/unsaved";
import { useCloseAsk } from "../files/useCloseAsk";
import { agentCount } from "../notebook/chrome";
import { createNotebook } from "../notebook/create";
import { NotebookShell } from "../notebook/NotebookShell";
import { notebookUnsaved } from "../notebook/unsaved";
import { Deposit } from "./Deposit";
import { Dock, type DockTab } from "./Dock";
import { FirstEnvironment } from "./FirstEnvironment";
import { FarFolder } from "./far/FarFolder";
import { PlaceButton, usePlaceAsks } from "./far/PlaceButton";
import type { FarFolders } from "./far/useFarFolders";
import type { Fresh } from "./fresh";
import { KeptResults } from "./KeptResults";
import { kindOf, withKindOf } from "./kinds";
import { OpenTabs } from "./OpenTabs";
import { SidePanel } from "./SidePanel";
import type { AnalysisSession } from "./useAnalysis";
import { Results, Variables } from "./Variables";

/** The editor comes with the first script: a person with only notebooks does not wait for it. */
const ScriptShell = lazy(() =>
  import("../scripts/ScriptShell").then((module) => ({ default: module.ScriptShell })),
);

/**
 * The place called Analysis (ADR-0073; analysis.html, notebook.html): the side panel lists the scripts and the notebooks of the project,
 * the open one is in the middle, and the dock has the agent and the results.
 */
export function AnalysisShell({ far, ...rest }: Parameters<typeof ProjectAnalysis>[0]) {
  return far.session !== undefined && rest.page === undefined ? (
    <FarFolder key={far.session.folder.id} far={far} session={far.session} />
  ) : (
    <ProjectAnalysis far={far} {...rest} />
  );
}

function ProjectAnalysis({
  session,
  far,
  page,
}: {
  /** The folders of other computers, and which one is chosen. */
  far: FarFolders;
  /** A page has the middle, and not a document: the kept results (`#/kept-results`) or the package (`#/deposit`). */
  page: "kept-results" | "deposit" | undefined;
  /** What is open, kept above this view (`useAnalysis`): leaving the view does not drop it. */
  session: AnalysisSession;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const info = useRequest("app.info", {});
  useDockDefault(380);
  const { notebooks, scripts, tabs, active, close, asking } = session;
  const { doc } = notebooks;

  const [failure, setFailure] = useState<string>();
  /** The line of a script that an error points at; it is asked once, so it is forgotten when something else is opened. */
  const [goTo, setGoTo] = useState<{ path: string; line: number }>();
  const { open: openTab } = session;
  const open = useCallback(
    (path: string, line?: number) => {
      setGoTo(line === undefined ? undefined : { path, line });
      openTab(path);
      if (page !== undefined) go("notebook");
    },
    [openTab, page],
  );
  /** The notebook just made: its first cell is where the person writes. */
  const fresh = useRef<Fresh>(undefined);
  const { reload: reloadNotebooks } = doc.files;
  const { reload: reloadScripts } = scripts.list;
  const make = useCallback(
    async (kind: "script" | "notebook") => {
      const from = document.activeElement;
      setFailure(
        await createNotebook({
          create: () =>
            kind === "script"
              ? bridge.request("scripts.create", {})
              : bridge.request("notebook.create", {}),
          reload: kind === "script" ? reloadScripts : reloadNotebooks,
          open: (path) => {
            fresh.current = { path, from };
            open(path);
          },
        }),
      );
    },
    [bridge, reloadScripts, reloadNotebooks, open],
  );
  const rename = async (path: string, name: string) => {
    const checked = checkRename(withKindOf(path, name.trim()), { path });
    if ("error" in checked) return checked;
    if ("unchanged" in checked) return { path };
    try {
      await bridge.request("files.rename", { from: path, to: checked.path });
    } catch (failure) {
      return { error: reasonOf(messageOf(failure), baseName(checked.path), dirName(path)) };
    }
    session.moved(path, checked.path);
    if (kindOf(path) === "script") reloadScripts();
    else reloadNotebooks();
    return checked;
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.altKey || event.shiftKey || event.key.toLowerCase() !== "n")
        return;
      event.preventDefault();
      void make("script");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [make]);

  const placeAsks = usePlaceAsks(far);
  // A tab with text that would be lost asks before it closes, with the question of Files.
  const closeAsk = useCloseAsk();
  const questioning = closeAsk.open;
  // The guard for switching project and closing the window asks nothing while this question is open.
  useEffect(() => {
    asking.current = questioning;
    return () => {
      asking.current = false;
    };
  }, [asking, questioning]);
  const askClose = (path: string) => {
    if (questioning || unsavedGuard.isLeaving()) return;
    if (!session.loses(path)) return close(path);
    const notebook = kindOf(path) === "notebook" ? doc.docOf(path) : undefined;
    closeAsk.begin({
      documents:
        notebook === undefined
          ? filesUnsaved(scripts.documents, [path])
          : [notebookUnsaved(notebook)],
      proceed: () => close(path),
    });
  };

  const agent = agentCount(doc.rows);
  const waiting = (file: NotebookFile): boolean =>
    file.path === doc.path && doc.notebook !== undefined
      ? agent.notRun > 0
      : (file.agentCells ?? 0) > 0;
  const bar = tabs.length > 0 && (
    <OpenTabs
      paths={tabs}
      active={active}
      onSelect={open}
      onClose={askClose}
      isDirty={session.isDirty}
    />
  );
  /** The tab of the dock is of the place: it stays while one goes from one document to another. */
  const [dockTab, setDockTab] = useState<DockTab>("results");
  const known = doc.files.data !== undefined && scripts.list.data !== undefined;
  const empty = known && doc.files.data?.length === 0 && scripts.list.data?.scripts.length === 0;
  return (
    <>
      <SidePanel
        scripts={scripts.list.data?.scripts}
        notebooks={doc.files.data}
        active={active}
        error={failure ?? doc.files.error ?? scripts.list.error}
        waiting={waiting}
        page={page}
        place={<PlaceButton far={far} asks={placeAsks} />}
        onCreate={{ script: () => void make("script"), notebook: () => void make("notebook") }}
        onSelect={open}
        busy={notebooks.runs.runningIn}
        onRename={rename}
        onShowInFiles={goFile}
      />
      {page === "deposit" ? (
        <Deposit />
      ) : page === "kept-results" ? (
        <KeptResults onOpen={open} />
      ) : session.proposing ? (
        <main className="main an-main" aria-label={t`Create an environment`}>
          <h1 className="sr-only">{t`Create an environment`}</h1>
          <FirstEnvironment
            project={info.data?.projectName}
            onNotNow={() => notebooks.propose(false)}
          />
        </main>
      ) : active === undefined ? (
        <>
          <main className="main an-main" aria-label={t`Analysis`}>
            <h1 className="sr-only">{t`Analysis`}</h1>
            {known ? (
              <Empty
                title={empty ? t`Analyse your data` : t`Choose a script or a notebook in the list`}
                acts={
                  <>
                    <button className="btn" type="button" onClick={() => void make("script")}>
                      {t`New script`}
                    </button>
                    <button className="btn" type="button" onClick={() => void make("notebook")}>
                      {t`New notebook`}
                    </button>
                  </>
                }
              >
                {t`Notebooks in Python or R and scripts in Python, on this computer or on another one. The figures and tables that you keep go to the manuscript.`}
              </Empty>
            ) : (
              <p className="empty">{t`Loading…`}</p>
            )}
          </main>
          <Dock
            path={undefined}
            placeholder=""
            about=""
            subject=""
            tab={dockTab}
            onTab={setDockTab}
            draft={undefined}
          >
            <Results label={t`Results of the kernel`}>
              <Variables source={undefined} state="none" />
            </Results>
          </Dock>
        </>
      ) : kindOf(active) === "script" ? (
        <Suspense fallback={<main className="main">{bar}</main>}>
          <ScriptShell
            key={active}
            path={active}
            session={scripts}
            tabs={bar}
            fresh={fresh}
            goTo={goTo?.path === active ? goTo : undefined}
            onOpen={open}
            dockTab={dockTab}
            onDockTab={setDockTab}
            onCreateEnvironment={() => notebooks.propose(true)}
          />
        </Suspense>
      ) : (
        <NotebookShell
          session={notebooks}
          tabs={bar}
          fresh={fresh}
          asked={session.asked}
          onShown={session.shown}
          dockTab={dockTab}
          onDockTab={setDockTab}
        />
      )}
      {closeAsk.dialog}
    </>
  );
}
