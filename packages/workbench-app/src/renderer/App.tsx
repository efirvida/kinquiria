import type { AppInfo, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  type ComponentProps,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AppearanceSync } from "./appearance/sync";
import { BridgeProvider, type Request, useBridge, useEvent, useRequest } from "./bridge/bridge";
import { projectCache } from "./bridge/project-cache";
import { useReaderTarget } from "./pdf/target";
import {
  discoverPlace,
  go,
  goFile,
  mainManuscript,
  mapHref,
  resetProjectNavigation,
  useHash,
  useRoute,
} from "./route";
import { Bell, ForYouList } from "./shell/ForYou";
import { Help } from "./shell/HelpDialog";
import { useTellAgent } from "./shell/looking";
import { Palette, usePaletteKey } from "./shell/Palette";
import type { Recent } from "./shell/recent";
import { Toasts } from "./shell/Toasts";
import { useForYou } from "./shell/useForYou";
import { useHistoryKeys } from "./shell/useHistoryKeys";
import { useNoteRecent } from "./shell/useRecents";
import { ActivityBar } from "./ui/ActivityBar";
import { AgentModelProvider } from "./ui/AgentModel";
import { type EditorCommand, editorCommands } from "./ui/editor-commands";
import { PanelToggles } from "./ui/PanelToggles";
import { usePanels } from "./ui/panels";
import { onProjectAsk } from "./ui/project-ask";
import { Splitter, usePanelShortcuts } from "./ui/Splitter";
import { StatusBar } from "./ui/StatusBar";
import { TitleBar } from "./ui/TitleBar";
import { unsavedGuard } from "./unsaved";
import { AgentShell } from "./views/agent/AgentShell";
import { FarNotebooks } from "./views/analysis/far/FarNotebooks";
import { useFarFolders } from "./views/analysis/far/useFarFolders";
import { useAnalysis } from "./views/analysis/useAnalysis";
import { useJobsAsk } from "./views/analysis/useJobsAsk";
import { ComputersShell } from "./views/computers/ComputersShell";
import { EnvironmentsShell } from "./views/environments/EnvironmentsShell";
import { FilesShell, type Leaving } from "./views/files/FilesShell";
import { groupOf } from "./views/files/file-groups";
import { isFileTab } from "./views/files/page-tab";
import { useCloseAsk } from "./views/files/useCloseAsk";
import { useFilesSession } from "./views/files/useFilesSession";
import { LedgerShell } from "./views/ledger/LedgerShell";
import { LibraryShell } from "./views/library/LibraryShell";
import { useMapSession } from "./views/map/useMapSession";
import { NotesShell } from "./views/notes/NotesShell";
import { useNotes } from "./views/notes/useNotes";
import { forgetOpenPdfs } from "./views/reader/openPdfs";
import { createStartup, type Project } from "./views/startup/controller";
import { Start } from "./views/startup/Start";
import { StartupDialog } from "./views/startup/StartupDialog";
import { Welcome } from "./views/startup/Welcome";

// The map view brings xyflow and its stylesheet; they load only when someone opens a map.
const MapShell = lazy(() =>
  import("./views/map/MapShell").then((module) => ({ default: module.MapShell })),
);

// Analysis brings its editor and what draws the outputs; same treatment.
const AnalysisShell = lazy(() =>
  import("./views/analysis/AnalysisShell").then((module) => ({ default: module.AnalysisShell })),
);

// Settings are ten pages that most visits do not open.
const SettingsShell = lazy(() =>
  import("./views/settings/SettingsShell").then((module) => ({ default: module.SettingsShell })),
);

/** Settings, with their place kept while they load. */
function Settings(props: ComponentProps<typeof SettingsShell>) {
  const { t } = useLingui();
  return (
    <Suspense
      fallback={
        <main className="main" aria-label={t`Settings`}>
          <p className="empty">
            <Trans>Loading…</Trans>
          </p>
        </main>
      }
    >
      <SettingsShell {...props} />
    </Suspense>
  );
}

/**
 * The Manuscripts entry of the activity bar (ADR-0060, S8): the manuscript is a viewer inside Files, so `#/manuscript` hands
 * the project's main manuscript to Files and leaves.
 */
function ManuscriptRedirect() {
  const { t } = useLingui();
  const list = useRequest("manuscript.list", {});
  const { data, error } = list;
  useEffect(() => {
    if (data !== undefined) goFile(mainManuscript(data));
    else if (error !== undefined) goFile(undefined);
  }, [data, error]);
  return (
    <main className="main" aria-label={t`File viewer`}>
      <p className="empty">
        <Trans>Opening the manuscript…</Trans>
      </p>
    </main>
  );
}

function useConnection(info: Request<AppInfo>): string {
  const { t } = useLingui();
  if (info.data) {
    const { protocol, projectName } = info.data;
    return t`Connected · protocol ${protocol} · ${projectName}`;
  }
  const { error } = info;
  return error === undefined ? t`Connecting…` : t`Not connected · ${error}`;
}

function Workbench({
  project,
  home,
  onSwitch,
}: {
  project?: Project | undefined;
  /** The person's home folder, so that a path under it is shown short. */
  home?: string | undefined;
  onSwitch?: (() => void) | undefined;
}) {
  const bridge = useBridge();
  const { t } = useLingui();
  const info = useRequest("app.info", {});
  const connection = useConnection(info);
  useEvent("project.renamed", info.reload);
  const files = useRequest("files.tree", project ? {} : null);
  // The descriptor is in the hidden folder, which the tree never lists: an empty project has no entries.
  const empty = files.data?.entries.length === 0;
  useEvent("files.changed", () => {
    if (empty) files.reload();
  });
  const projectPath = project?.path;
  const opened = useRef<string>(undefined);
  const about = info.data;
  useEffect(() => {
    // Where a project opens is chosen once: what comes to an empty one afterwards moves nobody.
    if (!projectPath || !files.data || !about || opened.current === projectPath) return;
    opened.current = projectPath;
    // Who went somewhere while the files were being read stays there, also in an empty project.
    if (window.location.hash) return;
    // A copy to review is one manuscript: it opens there.
    if (about.reviewCopy !== undefined) goFile(about.reviewCopy);
    else go(empty ? "start" : "files");
  }, [projectPath, files.data, about, empty]);
  const route = useRoute();
  const view =
    route === "start" && project
      ? "start"
      : route.startsWith("settings")
        ? "settings"
        : route === "files"
          ? "files"
          : route === "agent"
            ? "agent"
            : route === "manuscript"
              ? "manuscript"
              : route === "map" || route === "notes"
                ? route
                : route === "notebook" || route === "kept-results" || route === "deposit"
                  ? "notebook"
                  : route === "environments"
                    ? "environments"
                    : route === "computers"
                      ? "computers"
                      : route === "ledger"
                        ? "ledger"
                        : "library";
  useTellAgent(view);
  // What this computer remembers of the project goes by its folder; in a browser, by its name.
  const memory = project?.path ?? about?.projectName;
  // The open files outlive the Files view: leaving it for another activity keeps them.
  const filesSession = useFilesSession(memory);
  // So does the open map: leaving Maps keeps it, and the guards see its unsaved edits.
  const seen = useRef({ map: false, notebook: false });
  seen.current.map ||= view === "map" || view === "notes";
  seen.current.notebook ||= view === "notebook";
  const mapSession = useMapSession(seen.current.map, view === "map");
  const noteSession = useNotes(seen.current.map);
  const analysis = useAnalysis(seen.current.notebook, filesSession.documents, memory);
  // Where Analysis is, and what is open in the folders of other computers.
  const far = useFarFolders(seen.current.notebook || view === "computers");
  // A note or a card of a map asks for the notebook it was made in.
  const { open: openNotebook } = analysis;
  useEffect(() => {
    const open = (event: Event) => {
      openNotebook((event as CustomEvent<string>).detail);
      go("notebook");
    };
    window.addEventListener("kinquiria-notebook", open);
    return () => window.removeEventListener("kinquiria-notebook", open);
  }, [openNotebook]);
  // A file of Files opened in its place of work (ADR-0060 §4a).
  const leaveFiles = ({ place, path, make, cell }: Leaving) => {
    if (place === "notes") {
      if (path !== undefined) window.location.hash = mapHref(path);
      else go("notes");
    } else {
      if (path !== undefined && make === undefined) analysis.open(path, cell);
      // What is new is made by the server, which names it; when it cannot be, Analysis opens and says what it has.
      else
        void bridge
          .request(make === "script" ? "scripts.create" : "notebook.create", {
            ...(path === undefined ? {} : { data: path }),
          })
          .then(
            (made) => analysis.open(made.path),
            () => undefined,
          );
      go("notebook");
    }
  };
  const state = info.data ? "connected" : info.error !== undefined ? "failed" : "connecting";
  const forYou = useForYou();
  // What opened the list or the search box gets the focus back.
  const opener = useRef<HTMLElement>(null);
  const [listOpen, setListOpen] = useState(false);
  // What the search box begins with; undefined while it is closed.
  const [searching, setSearching] = useState<string>();
  const [editor, setEditor] = useState<readonly EditorCommand[]>([]);
  const toggleList = (from: HTMLElement) => {
    opener.current = from;
    setListOpen((open) => !open);
  };
  usePaletteKey((commands) => {
    if (searching === undefined) {
      opener.current = document.activeElement as HTMLElement | null;
      setEditor(editorCommands());
    }
    setSearching(commands ? "> " : searching === undefined ? "" : undefined);
  });
  const panels = usePanels();
  usePanelShortcuts();
  useHistoryKeys();
  // A new search has the page to itself; building one has the vocabulary beside it (discover-search.html#start).
  const discovering = discoverPlace(useHash())?.page;
  const reading = useReaderTarget();
  const file = groupOf(filesSession.layout).active;
  const inFront: Recent | undefined =
    view === "files" && file !== undefined && isFileTab(file)
      ? { kind: "file", id: file }
      : route === "notebook" && far.session === undefined && analysis.active !== undefined
        ? { kind: "analysis", id: analysis.active }
        : route === "reader" && reading !== undefined && "ref" in reading
          ? { kind: "reference", id: reading.ref }
          : undefined;
  useNoteRecent(memory, inFront);
  const noDock =
    // The reader with no PDF has nothing to say beside it.
    (route === "reader" && reading === undefined) ||
    discovering === "question" ||
    discovering === "works" ||
    view === "start" ||
    view === "settings" ||
    view === "agent" ||
    // The form that makes the first environment has the place to itself (notebook-first-use.html).
    (view === "notebook" &&
      (far.session === undefined
        ? analysis.proposing
        : route === "notebook" && !far.session.hasDock));
  return (
    <div className="app">
      <TitleBar
        projectName={info.data?.projectName ?? project?.name}
        onSwitch={onSwitch}
        onSearch={(from) => {
          opener.current = from;
          setEditor([]);
          setSearching("");
        }}
        bell={
          // An empty project has no list yet (start.html): the bell comes with the first thing in it.
          view === "start" &&
          forYou.waiting + forYou.running + forYou.earlier.length === 0 ? null : (
            <Bell waiting={forYou.waiting} open={listOpen} onToggle={toggleList} />
          )
        }
      />
      <div
        className={`workbench${noDock ? " no-dock" : ""}${panels.side.hidden ? " side-hidden" : ""}${panels.dock.hidden ? " dock-hidden" : ""}`}
      >
        <ActivityBar route={view === "start" ? "files" : route} files={empty ? "start" : "files"} />
        <PanelToggles hasDock={!noDock} />
        <Splitter panel="side" />
        {!noDock && <Splitter panel="dock" />}
        {view === "start" && project && (
          <Start project={project} name={info.data?.projectName ?? project.name} home={home} />
        )}
        {view === "settings" && <Settings route={route} projectName={info.data?.projectName} />}
        {view === "agent" && <AgentShell />}
        {view === "files" && <FilesShell session={filesSession} onLeave={leaveFiles} />}
        {view === "manuscript" && <ManuscriptRedirect />}
        {view === "map" && (
          <Suspense
            fallback={
              <main className="main" aria-label={t`Map`}>
                <p className="empty">
                  <Trans>Loading…</Trans>
                </p>
              </main>
            }
          >
            <MapShell session={mapSession} notes={noteSession} />
          </Suspense>
        )}
        {view === "notes" && (
          <NotesShell
            session={noteSession}
            maps={mapSession.maps}
            projectName={info.data?.projectName ?? project?.name ?? ""}
          />
        )}
        {view === "notebook" && (
          <Suspense
            fallback={
              <main className="main an-main" aria-label={t`Analysis`}>
                <p className="empty">
                  <Trans>Loading…</Trans>
                </p>
              </main>
            }
          >
            <AnalysisShell
              session={analysis}
              far={far}
              page={route === "kept-results" || route === "deposit" ? route : undefined}
            />
          </Suspense>
        )}
        {view === "environments" && <EnvironmentsShell />}
        {view === "computers" && <ComputersShell far={far} />}
        {view === "ledger" && <LedgerShell />}
        {view === "library" && <LibraryShell />}
        <Toasts list={forYou} />
      </div>
      <StatusBar
        connection={{ state, text: connection }}
        running={forYou.running}
        listOpen={listOpen}
        onList={toggleList}
      />
      {listOpen && (
        <ForYouList
          list={forYou}
          onClose={(focus) => {
            setListOpen(false);
            if (focus) opener.current?.focus();
          }}
        />
      )}
      {searching !== undefined && (
        <Palette
          key={searching}
          first={searching}
          editor={editor}
          project={memory}
          inFront={inFront}
          onClose={() => {
            setSearching(undefined);
            opener.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/** Settings opened from Welcome: the same page, for all projects, and nothing else of the workbench until one is open. */
function SettingsAlone() {
  const { t } = useLingui();
  const route = useRoute();
  usePanelShortcuts();
  useHistoryKeys();
  const panels = usePanels();
  return (
    <div className="app">
      <TitleBar
        onSwitch={() => {
          window.location.hash = "#/welcome";
        }}
      />
      <div className={`workbench no-dock${panels.side.hidden ? " side-hidden" : ""}`}>
        <ActivityBar route={route} closed />
        <PanelToggles hasDock={false} />
        <Splitter panel="side" />
        <Settings route={route} closed />
      </div>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: a footer of the app is the page's contentinfo landmark, which takes a name. */}
      <footer className="statusbar" aria-label={t`Status bar`} />
    </div>
  );
}

function Desktop({ bridge }: { bridge: WorkbenchBridge }) {
  const route = useRoute();
  const controller = useMemo(() => createStartup(projectCache(bridge).bridge), [bridge]);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  useEffect(() => {
    void controller.start();
    return () => controller.dispose();
  }, [controller]);
  // Leaving with unsaved text asks first (files.html #close): switching project, and closing the window.
  const leave = useCloseAsk();
  const beginLeave = leave.begin;
  const jobs = useJobsAsk(state.session?.active?.path);
  const { ask: askJobs } = jobs;
  const askLeave = useCallback(
    (go: () => void, cancelled?: () => void) => {
      // What runs is asked about last: with the text saved or let go, it is what is left to lose.
      const then = () => askJobs(go, cancelled);
      // Every view's unsaved documents are one question, whichever view is shown.
      const documents = unsavedGuard.documents();
      if (documents.length === 0) return then();
      // One question at a time: a tab being closed is already asking.
      if (unsavedGuard.asking()) return cancelled?.();
      unsavedGuard.setLeaving(true);
      beginLeave({
        documents,
        proceed: (answer) => {
          if (answer === "discard") for (const document of documents) document.discard();
          unsavedGuard.setLeaving(false);
          then();
        },
        cancelled: () => {
          unsavedGuard.setLeaving(false);
          cancelled?.();
        },
      });
    },
    [beginLeave, askJobs],
  );
  const inProject = state.session?.active != null;
  useEffect(
    () => (inProject ? onProjectAsk((what) => askLeave(() => controller.show(what))) : undefined),
    [inProject, askLeave, controller],
  );
  // Main holds the window's close while text is unsaved and asks here; it closes the window when told to.
  useEffect(
    () =>
      bridge.subscribe((event) => {
        if (event.event !== "window.closing") return;
        const shell = bridge as unknown as {
          request(method: string, params: object): Promise<unknown>;
        };
        askLeave(
          () => void shell.request("window.close", {}).catch(() => undefined),
          () => void shell.request("window.stay", {}).catch(() => undefined),
        );
      }),
    [bridge, askLeave],
  );
  const firstGeneration = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new project session (generation) resets the navigation.
  useEffect(() => {
    resetProjectNavigation();
    // A reload keeps the open PDFs; a different project starts with none.
    if (!firstGeneration.current) forgetOpenPdfs();
    firstGeneration.current = false;
  }, [state.generation]);
  // A project that the person opens begins in its files, and not in the place where the one before was left. A reload
  // of the window knows of no session before, and stays where it was.
  const opened = state.session && (state.session.active?.path ?? "");
  const { first } = state;
  const before = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (opened && before.current !== undefined && before.current !== opened) {
      if (first === undefined) window.location.hash = "";
      else goFile(first);
    }
    before.current = opened;
  }, [opened, first]);
  if (state.desktop === false)
    return (
      <>
        <Workbench />
        <Help welcome={false} />
      </>
    );
  return (
    <>
      {state.session?.active ? (
        <Workbench
          key={state.generation}
          project={state.session.active}
          home={state.session.home}
          onSwitch={() => askLeave(() => controller.show("selector"))}
        />
      ) : route.startsWith("settings") ? (
        <SettingsAlone />
      ) : (
        <Welcome state={state} controller={controller} />
      )}
      <Help welcome={!state.session?.active && !route.startsWith("settings")} />
      <StartupDialog state={state} controller={controller} />
      {leave.dialog}
      {jobs.dialog}
    </>
  );
}

export function App({ bridge }: { bridge: WorkbenchBridge }) {
  return (
    <BridgeProvider value={bridge}>
      <AppearanceSync />
      <AgentModelProvider>
        <FarNotebooks>
          <Desktop bridge={bridge} />
        </FarNotebooks>
      </AgentModelProvider>
    </BridgeProvider>
  );
}
