import { useBridge } from "../../bridge/bridge";
import { PRODUCT_NAME } from "../../product";
import { Icon } from "../../ui/Icon";
import { Mark } from "../../ui/Mark";
import { ThemeMenu } from "../../ui/ThemeMenu";
import { unavailable } from "../../ui/Unavailable";
import type { StartupState } from "./controller";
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
              A research workbench that keeps track of what you know and why.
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
              <p className="meta" {...unavailable("Setup checklist status")}>
                Setup status: not yet available.
              </p>
              <ul className="steps">
                <li className="step">
                  <Icon name="circle-dashed" size="lg" className="step-ico" />
                  <div className="step-body">
                    <p className="step-title">Connect a model provider</p>
                    <p className="meta">
                      Provider setup status: not yet available without an open project.
                    </p>
                  </div>
                </li>
                <li className="step">
                  <Icon name="circle-dashed" size="lg" className="step-ico" />
                  <div className="step-body">
                    <p className="step-title">Base environment: Python 3.12, R 4.4</p>
                    <p className="meta">Base environment installation: not yet available.</p>
                    <div className="step-progress">
                      <span
                        className="progress"
                        role="progressbar"
                        aria-label="Base environment setup"
                        aria-disabled="true"
                        aria-description="Base environment installation: not yet available"
                      >
                        <span />
                      </span>
                    </div>
                  </div>
                </li>
                <li className="step">
                  <Icon name="circle-dashed" size="lg" className="step-ico" />
                  <div className="step-body">
                    <p className="step-title">Sandbox: bubblewrap found</p>
                    <p className="meta">
                      Sandbox status: not yet available without an open project.
                    </p>
                  </div>
                </li>
                <li className="step is-optional">
                  <Icon name="circle-dashed" size="lg" className="step-ico" />
                  <div className="step-body">
                    <p className="step-title">
                      Optional: TeX Live for documents that need <code>--shell-escape</code>
                    </p>
                    <p className="meta">TeX Live installation: not yet available.</p>
                    <button
                      className="btn btn-sm step-action"
                      type="button"
                      {...unavailable("TeX Live installation")}
                    >
                      <Icon name="download" />
                      Install…
                    </button>
                  </div>
                </li>
              </ul>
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
