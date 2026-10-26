import type { AppInfo, WorkbenchBridge } from "@gentle-science/workbench-server/protocol";
import { lazy, Suspense, useState } from "react";
import { BridgeProvider, type Request, useRequest } from "./bridge/bridge";
import { PRODUCT_NAME } from "./product";
import { HREF, useRoute } from "./route";
import { Icon } from "./ui/Icon";
import { AgentShell } from "./views/agent/AgentShell";
import { FilesShell } from "./views/files/FilesShell";
import { LibraryShell } from "./views/library/LibraryShell";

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
  const view =
    route === "files"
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
  const state = info.data ? "connected" : info.error !== undefined ? "failed" : "connecting";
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
      <header className="titlebar">
        <div className="titlebar-start">
          <span className="lockup">
            <span className="b">{PRODUCT_NAME}</span>
          </span>
        </div>
      </header>
      <div
        className={
          view === "agent" || view === "notebook" || route === "discover"
            ? "workbench no-dock"
            : "workbench"
        }
      >
        <nav className="activitybar" aria-label="Activities">
          <a
            className="act"
            href={HREF.agent}
            aria-label="Agent"
            title="Agent"
            aria-current={view === "agent" ? "page" : undefined}
          >
            <Icon name="sparkle" size="lg" />
          </a>
          <a
            className="act"
            href={HREF.files}
            aria-label="Files"
            title="Files"
            aria-current={view === "files" ? "page" : undefined}
          >
            <Icon name="folder" size="lg" />
          </a>
          <a
            className="act"
            href={HREF.manuscript}
            aria-label="Manuscripts"
            title="Manuscripts"
            aria-current={view === "manuscript" ? "page" : undefined}
          >
            <Icon name="file-text" size="lg" />
          </a>
          <a
            className="act"
            href={HREF.library}
            aria-label="Library"
            title="Library"
            aria-current={view === "library" ? "page" : undefined}
          >
            <Icon name="library" size="lg" />
          </a>
          <a
            className="act"
            href={HREF.map}
            aria-label="Maps and notes"
            title="Maps and notes"
            aria-current={view === "map" ? "page" : undefined}
          >
            <Icon name="network" size="lg" />
          </a>
          <a
            className="act"
            href={HREF.notebook}
            aria-label="Notebooks"
            title="Notebooks"
            aria-current={view === "notebook" ? "page" : undefined}
          >
            <Icon name="notebook" size="lg" />
          </a>
          <span className="spacer" />
        </nav>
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
            <MapShell />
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
      <footer className="statusbar">
        <div>
          <span role="status" className={`sb-item status status-${state}`}>
            {connection(info)}
          </span>
          {extra !== undefined && (
            <>
              <span className="sb-sep" aria-hidden="true" />
              <span className="sb-item">{extra}</span>
            </>
          )}
        </div>
        <div />
      </footer>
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
