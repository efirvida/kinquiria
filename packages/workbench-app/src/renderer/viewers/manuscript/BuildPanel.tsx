import { Icon } from "../../ui/Icon";
import { type Build, panelOf } from "./build";

/** The Build dock tab (files-manuscript.html #build): the last build, what writes the files around it, and Build PDF. */
export function BuildPanel({
  file,
  build,
  pages,
  onBuild,
}: {
  file: string;
  build: Build;
  /** How many pages the built PDF has, once it is open. */
  pages: number | undefined;
  onBuild(): void;
}) {
  const view = panelOf(build, file, pages);
  return (
    <>
      <div className="dock-head">
        <h2>Build</h2>
        <span className={view.chip.className}>
          {view.chip.icon !== undefined && <Icon name={view.chip.icon} />}
          {view.chip.text}
        </span>
      </div>
      <div className="dock-scroll">
        <article className="card build-card" aria-label="Last build">
          <p className="build-line">
            {view.line.icon !== undefined && (
              <Icon name={view.line.icon} {...(view.line.ok ? { className: "is-on" } : {})} />
            )}
            {view.line.text}
            {view.line.figure !== undefined && <span className="tnum">{view.line.figure}</span>}
          </p>
          <p className="meta">
            {view.file}
            {view.pages !== undefined && (
              <>
                {" · "}
                <span className="tnum">{view.pages}</span>
              </>
            )}
          </p>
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
