import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import type { Build } from "./build";

/**
 * The PDF preview as files-manuscript.html draws it: the file's name, the page count and the "synced to line" chip, then the
 * page. This build ships no TeX toolchain, so there is no page to show and no page count: the pane says why, and the chip
 * is drawn unavailable (SyncTeX follows the cursor only in a PDF this build cannot make).
 */
export function PdfPane({ file, line, build }: { file: string; line: number; build: Build }) {
  return (
    <section className="pane" aria-label="PDF preview">
      <div className="pane-head">
        <span className="path">{file.replace(/\.tex$/i, ".pdf")}</span>
        <span className="grow" />
        <span
          className="chip chip-notrun"
          {...unavailable("Following the cursor in the PDF (SyncTeX)")}
        >
          <Icon name="refresh" />
          Synced to line <span className="tnum">{line}</span>
        </span>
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
