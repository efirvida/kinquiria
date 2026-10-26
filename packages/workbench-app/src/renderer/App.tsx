import type { AppInfo, WorkbenchBridge } from "@gentle-science/workbench-server/protocol";
import { lazy, Suspense, useState } from "react";
import { BridgeProvider, type Request, useEvent, useRequest } from "./bridge/bridge";
import { useRoute } from "./route";
import { ActivityBar } from "./ui/ActivityBar";
import { PanelToggles } from "./ui/PanelToggles";
import { usePanels } from "./ui/panels";
import { Splitter, usePanelShortcuts } from "./ui/Splitter";
import { StatusBar, type StatusItem } from "./ui/StatusBar";
import { TitleBar } from "./ui/TitleBar";
import { AgentShell } from "./views/agent/AgentShell";
import { FilesShell } from "./views/files/FilesShell";
import { LibraryShell } from "./views/library/LibraryShell";
import { SettingsShell } from "./views/settings/SettingsShell";

// The map view brings xyflow and its stylesheet; they load only when someone opens a map.
const MapShell = lazy(() =>
  import("./views/map/MapShell").then((module) => ({ default: module.MapShell })),
);

// The manuscript and notebook views bring CodeMirror and its stylesheet; same treatment.
const ManuscriptShell = lazy(() =>
  import("./views/manuscript/ManuscriptShell").then((module) => ({
    default: module.ManuscriptShell,
  })),
);
const NotebookShell = lazy(() =>
  import("./views/notebook/NotebookShell").then((module) => ({ default: module.NotebookShell })),
);

function connection(info: Request<AppInfo>): string {
  if (info.data) return `Connected · protocol ${info.data.protocol} · ${info.data.projectName}`;
  if (info.error !== undefined) return `Not connected · ${info.error}`;
  return "Connecting…";
}

function Workbench() {
  const info = useRequest("app.info", {});
  const route = useRoute();
  const view = route.startsWith("settings")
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
              : "library";
  const [libraries, setLibraries] = useState<string>();
  const [sessions, setSessions] = useState<string>();
  const [kernel, setKernel] = useState<string>();
  const [mapStatus, setMapStatus] = useState<StatusItem[]>([]);
  const state = info.data ? "connected" : info.error !== undefined ? "failed" : "connecting";
  const tasks = useRequest("tasks.list", {});
  useEvent("task.updated", tasks.reload);
  const running = tasks.data?.tasks.filter((task) => task.state === "running").length ?? 0;
  const panels = usePanels();
  usePanelShortcuts();
  const noDock =
    view === "settings" ||
    view === "agent" ||
    view === "notebook" ||
    view === "map" ||
    route === "discover";
  const extra =
    view === "library"
      ? libraries
      : view === "agent"
        ? sessions
        : view === "notebook"
          ? kernel
          : undefined;
  return (
    <div className="app">
      <TitleBar projectName={info.data?.projectName} />
      <div
        className={`workbench${noDock ? " no-dock" : ""}${panels.side.hidden ? " side-hidden" : ""}${panels.dock.hidden ? " dock-hidden" : ""}`}
      >
        <ActivityBar route={route} />
        <PanelToggles hasDock={!noDock} />
        <Splitter panel="side" />
        {!noDock && <Splitter panel="dock" />}
        {view === "settings" && (
          <SettingsShell route={route} projectName={info.data?.projectName} />
        )}
        {view === "agent" && <AgentShell onStatus={setSessions} />}
        {view === "files" && <FilesShell projectName={info.data?.projectName} />}
        {view === "manuscript" && (
          <Suspense
            fallback={
              <main className="main" aria-label="Manuscript">
                <p className="empty">Loading…</p>
              </main>
            }
          >
            <ManuscriptShell />
          </Suspense>
        )}
        {view === "map" && (
          <Suspense
            fallback={
              <main className="main" aria-label="Map">
                <p className="empty">Loading…</p>
              </main>
            }
          >
            <MapShell onStatus={setMapStatus} />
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
            <NotebookShell onStatus={setKernel} />
          </Suspense>
        )}
        {view === "library" && <LibraryShell onStatus={setLibraries} />}
      </div>
      <StatusBar
        running={running}
        environmentFirst={view === "settings"}
        connection={{ state, text: connection(info) }}
        items={
          view === "map"
            ? mapStatus
            : extra === undefined
              ? []
              : [{ icon: view === "notebook" ? "cpu" : "library", text: extra, title: extra }]
        }
      />
    </div>
  );
}

export function App({ bridge }: { bridge: WorkbenchBridge }) {
  return (
    <BridgeProvider value={bridge}>
      <Workbench />
    </BridgeProvider>
  );
}
