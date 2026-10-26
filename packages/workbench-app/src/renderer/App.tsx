import type { AppInfo, WorkbenchBridge } from "@gentle-science/workbench-server/protocol";
import { useState } from "react";
import { BridgeProvider, type Request, useRequest } from "./bridge/bridge";
import { PRODUCT_NAME } from "./product";
import { HREF } from "./route";
import { Icon } from "./ui/Icon";
import { LibraryShell } from "./views/library/LibraryShell";

function connection(info: Request<AppInfo>): string {
  if (info.data) return `Connected · protocol ${info.data.protocol} · ${info.data.projectName}`;
  if (info.error !== undefined) return `Not connected · ${info.error}`;
  return "Connecting…";
}

function Workbench() {
  const info = useRequest("app.info", {});
  const [libraries, setLibraries] = useState<string>();
  const state = info.data ? "connected" : info.error !== undefined ? "failed" : "connecting";
  return (
    <div className="app">
      <header className="titlebar">
        <div className="titlebar-start">
          <span className="lockup">
            <span className="b">{PRODUCT_NAME}</span>
          </span>
        </div>
      </header>
      <div className="workbench">
        <nav className="activitybar" aria-label="Activities">
          <a
            className="act"
            href={HREF.library}
            aria-label="Library"
            title="Library"
            aria-current="page"
          >
            <Icon name="library" size="lg" />
          </a>
          <span className="spacer" />
        </nav>
        <LibraryShell onStatus={setLibraries} />
      </div>
      <footer className="statusbar">
        <div>
          <span role="status" className={`sb-item status status-${state}`}>
            {connection(info)}
          </span>
          {libraries !== undefined && (
            <>
              <span className="sb-sep" aria-hidden="true" />
              <span className="sb-item">{libraries}</span>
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
