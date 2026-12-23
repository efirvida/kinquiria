import type { AppInfo, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import {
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
import { BridgeProvider, type Request, useEvent, useRequest } from "./bridge/bridge";
import { projectCache } from "./bridge/project-cache";
import { go, goFile, mainManuscript, resetProjectNavigation, useRoute } from "./route";
import { ActivityBar } from "./ui/ActivityBar";
import { PanelToggles } from "./ui/PanelToggles";
import { usePanels } from "./ui/panels";
import { Splitter, usePanelShortcuts } from "./ui/Splitter";
import { StatusBar, type StatusItem, type ViewStatus } from "./ui/StatusBar";
import { TitleBar } from "./ui/TitleBar";
import { unsavedGuard } from "./unsaved";
import { AgentShell } from "./views/agent/AgentShell";
import { EnvironmentsShell } from "./views/environments/EnvironmentsShell";
import { FilesShell } from "./views/files/FilesShell";
import { useCloseAsk } from "./views/files/useCloseAsk";
import { useFilesSession } from "./views/files/useFilesSession";
import { LedgerShell } from "./views/ledger/LedgerShell";
import { LibraryShell } from "./views/library/LibraryShell";
import { useMapSession } from "./views/map/useMapSession";
import { useNotes } from "./views/map/useNotes";
import { useNotebookSession } from "./views/notebook/useNotebookSession";
import { forgetOpenPdfs } from "./views/reader/openPdfs";
import { SettingsShell } from "./views/settings/SettingsShell";
import { createStartup, type Project } from "./views/startup/controller";
import { Start } from "./views/startup/Start";
import { StartupDialog } from "./views/startup/StartupDialog";
import { Welcome } from "./views/startup/Welcome";

// The map view brings xyflow and its stylesheet; they load only when someone opens a map.
const MapShell = lazy(() =>
  import("./views/map/MapShell").then((module) => ({ default: module.MapShell })),
);

// The notebook view brings CodeMirror and its stylesheet; same treatment.
const NotebookShell = lazy(() =>
  import("./views/notebook/NotebookShell").then((module) => ({ default: module.NotebookShell })),
);

/**
 * The Manuscripts entry of the activity bar (ADR-0060, S8): the manuscript is a viewer inside Files, so `#/manuscript` hands
 * the project's main manuscript to Files and leaves.
 */
function ManuscriptRedirect() {
  const list = useRequest("manuscript.list", {});
  const { data, error } = list;
  useEffect(() => {
    if (data !== undefined) goFile(mainManuscript(data));
    else if (error !== undefined) goFile(undefined);
  }, [data, error]);
  return (
    <main className="main" aria-label="File viewer">
      <p className="empty">Opening the manuscript…</p>
    </main>
  );
}

function connection(info: Request<AppInfo>): string {
  if (info.data) return `Connected · protocol ${info.data.protocol} · ${info.data.projectName}`;
  if (info.error !== undefined) return `Not connected · ${info.error}`;
  return "Connecting…";
}

function Workbench({
  project,
  onSwitch,
}: {
  project?: Project | undefined;
  onSwitch?: (() => void) | undefined;
}) {
  const info = useRequest("app.info", {});
  const files = useRequest("files.tree", project ? {} : null);
  const projectPath = project?.path;
  useEffect(() => {
    if (!projectPath || !files.data) return;
    // The descriptor is in the hidden folder, which the tree never lists: an empty project has no entries.
    const empty = files.data.entries.length === 0;
    if (!window.location.hash || empty) go(empty ? "start" : "library");
  }, [projectPath, files.data]);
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
              : route === "map"
                ? "map"
                : route === "notebook"
                  ? "notebook"
                  : route === "environments"
                    ? "environments"
                    : route === "ledger"
                      ? "ledger"
                      : "library";
  // The open files outlive the Files view: leaving it for another activity keeps them.
  const filesSession = useFilesSession();
  // So does the open map: leaving Maps keeps it, and the guards see its unsaved edits.
  const seen = useRef({ map: false, notebook: false });
  seen.current.map ||= view === "map";
  seen.current.notebook ||= view === "notebook";
  const mapSession = useMapSession(seen.current.map);
  const noteSession = useNotes(seen.current.map);
  const notebookSession = useNotebookSession(seen.current.notebook);
  const [libraries, setLibraries] = useState<StatusItem[]>([]);
  const [ledgerStatus, setLedgerStatus] = useState<readonly StatusItem[]>([]);
  const [sessions, setSessions] = useState<string>();
  const [notebookStatus, setNotebookStatus] = useState<ViewStatus>({ items: [], end: [] });
  const [mapStatus, setMapStatus] = useState<ViewStatus>({ items: [], end: [] });
  const state = info.data ? "connected" : info.error !== undefined ? "failed" : "connecting";
  const tasks = useRequest("tasks.list", {});
  useEvent("task.updated", tasks.reload);
  const running = tasks.data?.tasks.filter((task) => task.state === "running").length ?? 0;
  const panels = usePanels();
  usePanelShortcuts();
  const noDock =
    view === "start" ||
    view === "settings" ||
    view === "agent" ||
    view === "environments" ||
    view === "map";
  const extra = view === "agent" ? sessions : undefined;
  return (
    <div className="app">
      <TitleBar projectName={info.data?.projectName ?? project?.name} onSwitch={onSwitch} />
      <div
        className={`workbench${noDock ? " no-dock" : ""}${panels.side.hidden ? " side-hidden" : ""}${panels.dock.hidden ? " dock-hidden" : ""}`}
      >
        <ActivityBar route={view === "start" ? "files" : route} />
        <PanelToggles hasDock={!noDock} />
        <Splitter panel="side" />
        {!noDock && <Splitter panel="dock" />}
        {view === "start" && project && <Start project={project} />}
        {view === "settings" && (
          <SettingsShell route={route} projectName={info.data?.projectName} />
        )}
        {view === "agent" && <AgentShell onStatus={setSessions} />}
        {view === "files" && (
          <FilesShell projectName={info.data?.projectName} session={filesSession} />
        )}
        {view === "manuscript" && <ManuscriptRedirect />}
        {view === "map" && (
          <Suspense
            fallback={
              <main className="main" aria-label="Map">
                <p className="empty">Loading…</p>
              </main>
            }
          >
            <MapShell session={mapSession} notes={noteSession} onStatus={setMapStatus} />
          </Suspense>
        )}
        {view === "notebook" && (
          <Suspense
            fallback={
              <main className="main" aria-label="Notebook">
                <p className="empty">Loading…</p>
              </main>
            }
          >
            <NotebookShell session={notebookSession} onStatus={setNotebookStatus} />
          </Suspense>
        )}
        {view === "environments" && <EnvironmentsShell onStatus={setNotebookStatus} />}
        {view === "ledger" && <LedgerShell onStatus={setLedgerStatus} />}
        {view === "library" && <LibraryShell onStatus={setLibraries} />}
      </div>
      <StatusBar
        running={running}
        environmentFirst={view === "settings" || view === "start"}
        connection={{ state, text: connection(info) }}
        items={
          view === "library"
            ? libraries
            : view === "ledger"
              ? ledgerStatus
              : view === "map"
                ? mapStatus.items
                : view === "notebook" || view === "environments"
                  ? notebookStatus.items
                  : extra === undefined
                    ? []
                    : [
                        {
                          icon: view === "agent" ? "sparkle" : "library",
                          text: extra,
                          title: extra,
                        },
                      ]
        }
        afterEnvironment={view === "notebook" ? notebookStatus.afterEnvironment : undefined}
        endItems={
          view === "notebook" ? notebookStatus.end : view === "map" ? mapStatus.end : undefined
        }
        environmentItem={
          view === "notebook" || view === "environments" ? notebookStatus.environment : undefined
        }
        sandboxItem={
          view === "notebook" || view === "environments" ? notebookStatus.sandbox : undefined
        }
      />
    </div>
  );
}

function Desktop({ bridge }: { bridge: WorkbenchBridge }) {
  const controller = useMemo(() => createStartup(projectCache(bridge).bridge), [bridge]);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  useEffect(() => {
    void controller.start();
    return () => controller.dispose();
  }, [controller]);
  // Leaving with unsaved text asks first (files-close-unsaved.html): switching project, and closing the window.
  const leave = useCloseAsk();
  const beginLeave = leave.begin;
  const askLeave = useCallback(
    (then: () => void, cancelled?: () => void) => {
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
    [beginLeave],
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
  if (state.desktop === false) return <Workbench />;
  return (
    <>
      {state.session?.active ? (
        <Workbench
          key={state.generation}
          project={state.session.active}
          onSwitch={() => askLeave(() => controller.show("selector"))}
        />
      ) : (
        <Welcome state={state} controller={controller} />
      )}
      <StartupDialog state={state} controller={controller} />
      {leave.dialog}
    </>
  );
}

export function App({ bridge }: { bridge: WorkbenchBridge }) {
  return (
    <BridgeProvider value={bridge}>
      <AppearanceSync />
      <Desktop bridge={bridge} />
    </BridgeProvider>
  );
}
