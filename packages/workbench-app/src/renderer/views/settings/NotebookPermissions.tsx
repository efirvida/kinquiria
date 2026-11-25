import { useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Section } from "./shared";

/** ADR-0052: what the person chose to stop being asked about, each with a Forget that makes the agent ask again; with the notebook's restart question (ADR-0064), which they answer themselves. */
export function NotebookPermissions() {
  const bridge = useBridge();
  const list = useRequest("notebook.permissions.list", {});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const permissions = list.data?.permissions ?? [];
  const forget = async (row: (typeof permissions)[number]) => {
    setBusy(true);
    try {
      await bridge.request("notebook.permissions.forget", {
        kind: row.kind,
        scope: row.scope,
        ...(row.notebook === undefined ? {} : { notebook: row.notebook }),
      });
      setFailure(undefined);
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
      list.reload();
    }
  };
  return (
    <Section
      title="Remembered notebook permissions"
      description="Choices made with “Don’t ask again” when the agent asked to edit or run a cell. Forget one and the agent asks again."
    >
      {(failure ?? list.error) !== undefined && (
        <p className="meta" role="alert">
          {failure ?? list.error}
        </p>
      )}
      {permissions.length === 0 && !list.loading && list.error === undefined ? (
        <div className="card empty">
          <span className="tile" aria-hidden="true">
            <Icon name="cpu" size="lg" />
          </span>
          <div>
            <p className="row-title">Nothing remembered</p>
            <p className="meta">
              Choose “Don’t ask again” when the agent asks to edit or run a cell and it is listed
              here.
            </p>
          </div>
        </div>
      ) : (
        <ul className="rows card" aria-label="Remembered notebook permissions">
          {permissions.map((row) => {
            const what =
              row.kind === "run"
                ? "run cells"
                : row.kind === "restart"
                  ? "restart the kernel"
                  : "edit cells";
            const where =
              row.scope === "notebook"
                ? `in ${row.notebook}`
                : row.scope === "project"
                  ? "in this project"
                  : "everywhere";
            return (
              <li key={`${row.kind}:${row.scope}:${row.notebook ?? ""}`}>
                <span className="tile">
                  <Icon
                    name={
                      row.kind === "run" ? "cpu" : row.kind === "restart" ? "refresh" : "pencil"
                    }
                  />
                </span>
                <div className="grow">
                  <p className="row-title">
                    {row.kind === "run"
                      ? "Run cells"
                      : row.kind === "restart"
                        ? "Restart the kernel"
                        : "Edit cells"}
                  </p>
                  <p className="meta">
                    {row.scope === "notebook" ? (
                      <span className="mono">{row.notebook}</span>
                    ) : row.scope === "project" ? (
                      "This project"
                    ) : (
                      "Everywhere"
                    )}{" "}
                    · Allowed without asking
                  </p>
                </div>
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  aria-label={`Forget: ${what} ${where}`}
                  disabled={busy}
                  onClick={() => void forget(row)}
                >
                  Forget
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
