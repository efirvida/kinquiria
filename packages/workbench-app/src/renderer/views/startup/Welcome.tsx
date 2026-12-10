import { useBridge, useRequest } from "../../bridge/bridge";
import { PRODUCT_NAME } from "../../product";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Mark } from "../../ui/Mark";
import { ThemeMenu } from "../../ui/ThemeMenu";
import { unavailable, unavailableBecause } from "../../ui/Unavailable";
import type { StartupState } from "./controller";
import { readinessSteps, readinessSummary } from "./readiness";
import { chooseFolder, Recents, type StartupController } from "./StartupDialog";

export function Welcome({
  state,
  controller,
}: {
  state: StartupState;
  controller: StartupController;
}) {
  const bridge = useBridge();
  return (
    <div className="app">
      <header className="titlebar">
        <div className="titlebar-start">
          <Mark />
          <span className="lockup">
            <span className="b">{PRODUCT_NAME}</span>
          </span>
        </div>
        <div />
        <div className="titlebar-end">
          <button
            className="btn btn-ghost btn-icon"
            type="button"
            aria-haspopup="dialog"
            aria-expanded="false"
            aria-label="Notifications: 0 need you"
            aria-disabled="true"
            title="Notifications: not yet available"
          >
            <Icon name="bell" />
          </button>
          <ThemeMenu />
        </div>
      </header>
      <main className="welcome" aria-label="Welcome">
        <div className="welcome-inner">
          <header className="hero">
            <Mark />
            <h1 className="lockup lockup-lg">{PRODUCT_NAME}</h1>
            <p className="tagline">
              From first question to scientific work. Human-led. AI-assisted.
            </p>
            <div className="hero-actions">
              {/* biome-ignore lint/a11y/useValidAnchor: the mockup's hero action is an anchor to #/welcome. */}
              <a
                className="btn btn-primary btn-lg"
                href="#/welcome"
                onClick={(e) => {
                  e.preventDefault();
                  controller.show("new");
                }}
              >
                <Icon name="plus" />
                New project…
              </a>
              <button
                className="btn btn-lg"
                type="button"
                onClick={() => {
                  void chooseFolder(bridge).then((path) => {
                    if (path)
                      void controller.open({ path, name: path.split(/[\\/]/).at(-1) ?? path });
                  });
                }}
              >
                <Icon name="folder-open" />
                Open project…
              </button>
            </div>
          </header>
          <div className="welcome-grid">
            <section aria-labelledby="recent-title">
              <div className="block-head">
                <h2 className="block-title" id="recent-title">
                  Recent projects
                </h2>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  onClick={() => void controller.clearRecent()}
                >
                  Clear list
                </button>
              </div>
              <Recents
                projects={state.session?.recent ?? []}
                open={(p) => void controller.open(p)}
              />
            </section>
            <aside className="card setup" aria-labelledby="setup-title">
              <h2 className="block-title" id="setup-title">
                Getting ready
              </h2>
              <Checklist />
            </aside>
          </div>
        </div>
      </main>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: a footer of the app is the page's contentinfo landmark, which takes a name. */}
      <footer className="statusbar" aria-label="Status bar">
        <div>
          <button className="sb-item" type="button" {...unavailable("Version information")}>
            {PRODUCT_NAME}
          </button>
        </div>
        <div>
          <a className="sb-item" role="link" tabIndex={0} {...unavailable("Tasks list")}>
            <svg className="ring" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <circle className="trk" cx="8" cy="8" r="6" />
              <circle className="arc" cx="8" cy="8" r="6" />
            </svg>
            0 running
          </a>
          <span className="sb-sep" aria-hidden="true" />
          <button className="sb-item" type="button" {...unavailable("Check for updates")}>
            <Icon name="refresh" />
            Check for updates
          </button>
        </div>
      </footer>
    </div>
  );
}

/** The first-run checklist, read from this computer with no project open: what was found, never fetched. */
function Checklist() {
  const found = useRequest("startup.readiness", {});
  if (found.data === undefined)
    return (
      // No role: a refusal is announced once, by the chooser's alert; the checklist only states that it has nothing to show.
      <p className="meta">
        {found.error === undefined
          ? "Looking at this computer…"
          : `This computer could not be looked at: ${found.error}`}
      </p>
    );
  const steps = readinessSteps(found.data);
  return (
    <>
      <p className="meta">{readinessSummary(steps)}</p>
      <ul className="steps">
        {steps.map((step) => (
          <li
            key={step.id}
            className={`step${step.done ? " is-done" : ""}${step.optional ? " is-optional" : ""}`}
          >
            <Icon
              name={step.done ? "check-circle" : "circle-dashed"}
              size="lg"
              className="step-ico"
            />
            <div className="step-body">
              <p className="step-title">
                {step.title}
                <span className="sr-only">
                  {step.done ? " (done)" : step.optional ? " (not found)" : " (not done)"}
                </span>
              </p>
              <p className="meta">
                {step.meta}
                {step.tag !== undefined && <span className="tag">{step.tag}</span>}
              </p>
              {step.action !== undefined && (
                <button
                  className="btn btn-sm step-action"
                  type="button"
                  aria-disabled="true"
                  title={unavailableBecause(step.action.because)}
                >
                  <Icon name="download" />
                  {step.action.label}
                </button>
              )}
              {step.setting !== undefined && (
                <p className="meta step-where">
                  Change it in{" "}
                  <a
                    href={HREF[step.setting.route]}
                    aria-disabled="true"
                    title="Open a project first: Settings needs one"
                    onClick={(e) => e.preventDefault()}
                  >
                    {step.setting.label}
                  </a>
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
