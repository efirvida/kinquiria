import type { WorkbenchBridge } from "@gentle-science/workbench-server/protocol";
import { useEffect, useState } from "react";
import { PRODUCT_NAME } from "./product";

type Status =
  | { state: "connecting" }
  | { state: "connected"; protocol: number; projectName: string }
  | { state: "failed"; reason: string };

function statusText(status: Status): string {
  if (status.state === "connected")
    return `Connected · protocol ${status.protocol} · ${status.projectName}`;
  if (status.state === "failed") return `Not connected · ${status.reason}`;
  return "Connecting…";
}

export function App({ bridge }: { bridge: WorkbenchBridge }) {
  const [status, setStatus] = useState<Status>({ state: "connecting" });

  useEffect(() => {
    let current = true;
    bridge.request("app.info", {}).then(
      (info) =>
        current &&
        setStatus({ state: "connected", protocol: info.protocol, projectName: info.projectName }),
      (error: unknown) =>
        current &&
        setStatus({
          state: "failed",
          reason: error instanceof Error ? error.message : String(error),
        }),
    );
    return () => {
      current = false;
    };
  }, [bridge]);

  return (
    <div className="app">
      <header className="titlebar">
        <span className="lockup">{PRODUCT_NAME}</span>
      </header>
      <main className="screen">
        <h1 className="sr-only">Status</h1>
        <p role="status" className={`status status-${status.state}`}>
          {statusText(status)}
        </p>
      </main>
    </div>
  );
}
