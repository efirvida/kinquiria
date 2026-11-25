import { Icon } from "../../ui/Icon";
import type { Build } from "./build";

const CHIP = {
  idle: { className: "chip chip-notrun", text: "Not run" },
  building: { className: "chip chip-selected", text: "Building" },
  unavailable: { className: "chip chip-inconclusive", text: "Unavailable" },
  failed: { className: "chip chip-refuted", text: "Failed" },
} as const;

/** The Build dock tab (files-manuscript.html #build): the last build, what writes the files around it, and Build PDF. */
export function BuildPanel({
  file,
  build,
  onBuild,
}: {
  file: string;
  build: Build;
  onBuild(): void;
}) {
  const chip = CHIP[build.state];
  return (
    <>
      <div className="dock-head">
        <h2>Build</h2>
        <span className={chip.className}>{chip.text}</span>
      </div>
      <div className="dock-scroll">
        <article className="card build-card" aria-label="Last build">
          <p className="build-line">
            {build.state === "idle" && "No build yet"}
            {build.state === "building" && "Building…"}
            {build.state === "unavailable" && (
              <>
                <Icon name="alert" />
                TeX toolchain not available in this build
              </>
            )}
            {build.state === "failed" && (
              <>
                <Icon name="alert" />
                {build.message}
              </>
            )}
          </p>
          <p className="meta">{file.replace(/\.tex$/i, ".pdf")}</p>
          <p className="meta">
            <code>refs.bib</code> is written by the build from the Library, and{" "}
            <code>gs-values.tex</code> from the Ledger.
          </p>
          <div className="card-actions">
            <button
              className="btn btn-sm btn-primary"
              type="button"
              disabled={build.state === "building"}
              onClick={onBuild}
            >
              <Icon name="hammer" />
              Build PDF
            </button>
          </div>
        </article>
      </div>
    </>
  );
}
