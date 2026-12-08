import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { type Build, panelOf } from "./build";

/** What the build writes around the document: the line every state but a failure and a missing toolchain draws. */
function Writes() {
  return (
    <p className="meta">
      <code>refs.bib</code> is written by the build from the Library, and <code>gs-values.tex</code>{" "}
      from the Ledger.
    </p>
  );
}

/**
 * The Build dock tab (files-manuscript.html #build and files-manuscript-build.html): the last build, with what the server said
 * of it, and Build PDF. A build that did not work says why in a notice, then the error lines and the log.
 */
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
  const button = (label: string, title?: string) => {
    const waiting = title !== undefined;
    return (
      <button
        className="btn btn-sm btn-primary"
        type="button"
        {...(waiting ? { "aria-disabled": true, title } : {})}
        onClick={waiting ? undefined : onBuild}
      >
        <Icon name="hammer" />
        {label}
      </button>
    );
  };
  return (
    <>
      <div className="dock-head">
        <h2>Build</h2>
        <span className={view.chip.className}>
          {view.chip.icon !== undefined && (
            <Icon
              name={view.chip.icon}
              {...(view.chip.iconClass === undefined ? {} : { className: view.chip.iconClass })}
            />
          )}
          {view.chip.text}
        </span>
      </div>
      <div className="dock-scroll">
        <article className="card build-card" aria-label="Last build">
          {view.kind === "summary" && (
            <>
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
              <Writes />
              <div className="card-actions">{button("Build PDF")}</div>
            </>
          )}
          {view.kind === "building" && (
            <>
              <p className="build-line" role="status">
                <Icon name="refresh" className="spin" />
                {view.line}
              </p>
              {view.notes.map((note) => (
                <p className="meta" key={note}>
                  {note}
                </p>
              ))}
              <Writes />
              <p className="meta build-busy">
                <Icon name="info" />
                {view.busy}
              </p>
              <div className="card-actions">{button(view.button.label, view.button.title)}</div>
            </>
          )}
          {view.kind === "unavailable" && (
            <>
              <div className="notice is-warn" role="alert">
                <Icon name="alert" />
                <div className="conflict-body">
                  <p className="conflict-title">{view.title}</p>
                  <p>
                    {view.body.map((part) =>
                      typeof part === "string" ? part : <code key={part.code}>{part.code}</code>,
                    )}
                  </p>
                </div>
              </div>
              <div className="card-actions">
                <a className="btn btn-sm" href={HREF["settings-latex"]}>
                  <Icon name="hammer" />
                  {view.link}
                </a>
              </div>
            </>
          )}
          {view.kind === "failed" && (
            <>
              <div className="notice is-error" role="alert">
                <Icon name="x-circle" />
                <div className="conflict-body">
                  <p className="conflict-title">{view.title}</p>
                  <p>{view.sentence}</p>
                </div>
              </div>
              {view.meta !== undefined && (
                <p className="meta build-meta">
                  Tool: {view.meta.tool} · <span className="tnum">{view.meta.figure}</span>
                </p>
              )}
              {view.errors.length > 0 && (
                <>
                  <h3 className="build-sub">Errors found in the log</h3>
                  <ul className="build-errors" aria-label="Errors found in the log">
                    {view.errors.map((line, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: the server's lines can repeat, and the list never reorders
                      <li key={index}>
                        <Icon name="alert" />
                        <span>
                          <code>{line.code}</code>
                          {line.text !== "" && ` ${line.text}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {view.noErrors && (
                <p className="meta build-meta">No error lines were found in the log.</p>
              )}
              {view.log !== undefined && (
                <section className="build-log-wrap" aria-label="Log">
                  <h3 className="build-sub">Log</h3>
                  {view.log.cut !== undefined && (
                    <p className="meta log-cut">
                      <Icon name="info" />
                      {view.log.cut}
                    </p>
                  )}
                  {/* biome-ignore lint/a11y/useSemanticElements: the mockup's scrollable log is a pre with role="region" and a name */}
                  <pre
                    className="build-log"
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: the mockup's log is a focusable scroll area (tabindex 0)
                    tabIndex={0}
                    role="region"
                    aria-label={view.log.label}
                  >
                    <code>{view.log.text}</code>
                  </pre>
                </section>
              )}
              <div className="card-actions">{button(view.button)}</div>
            </>
          )}
        </article>
      </div>
    </>
  );
}
