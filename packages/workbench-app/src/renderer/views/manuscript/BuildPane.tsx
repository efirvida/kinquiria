import { Icon } from "../../ui/Icon";

export type Build =
  | { state: "idle" }
  | { state: "building" }
  | { state: "unavailable"; reason: string }
  | { state: "failed"; message: string };

/** Where the PDF would be. This build ships no TeX toolchain (ADR-0013 decision 20), and says so. */
export function BuildPane({ file, build }: { file: string; build: Build }) {
  return (
    <section className="pane" aria-label="PDF preview">
      <div className="pane-head">
        <span className="path">{file.replace(/\.tex$/i, ".pdf")}</span>
      </div>
      <div className="pane-body pdf-state" aria-live="polite">
        {build.state === "idle" && (
          <p className="empty">No PDF yet. Build asks the server to compile {file}.</p>
        )}
        {build.state === "building" && <p className="empty">Building…</p>}
        {build.state === "unavailable" && (
          <div className="notice is-warn">
            <Icon name="alert" />
            <div>
              <p className="build-title">TeX toolchain not available in this build</p>
              <p className="meta">{build.reason}</p>
            </div>
          </div>
        )}
        {build.state === "failed" && (
          <p className="notice is-error">
            <Icon name="alert" />
            {build.message}
          </p>
        )}
      </div>
    </section>
  );
}
