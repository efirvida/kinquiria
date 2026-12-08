import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { useEffect, useRef, useState } from "react";

// Native dialogs are preload-owned requests, not workspace RPCs (same contract as ImportContainer).
export const chooseFolder = (bridge: WorkbenchBridge): Promise<string | null> =>
  (
    bridge as unknown as {
      request(method: "dialog.chooseFolder", params: object): Promise<string | null>;
    }
  ).request("dialog.chooseFolder", {});

import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import type { createStartup, Project, StartupState } from "./controller";
import { MigrateCard, MigrateConfirm, migrateHeading } from "./Migrate";

export type StartupController = ReturnType<typeof createStartup>;
export function Recents({
  projects,
  open,
}: {
  projects: readonly Project[];
  open(project: Project): void;
}) {
  return (
    <ul className="recent card" aria-label="Recent projects">
      {projects.map((project) => (
        <li key={project.path}>
          <button className="recent-row" type="button" onClick={() => open(project)}>
            <Icon name="folder" size="lg" className="recent-ico" />
            <span className="recent-main">
              <span className="recent-name">{project.name}</span>
              <span className="recent-path mono">{project.path}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
const phases = [
  ["libraries", "Libraries"],
  ["saved-search-results", "Saved search results"],
  ["comments", "Comments"],
  ["keywords", "Keywords"],
] as const;

export function StartupDialog({
  state,
  controller,
}: {
  state: StartupState;
  controller: StartupController;
}) {
  const bridge = useBridge();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [error, setError] = useState("");
  const current = state.session?.active;
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (state.view === "closed") {
      if (el.open) el.close();
    } else if (!el.open) el.showModal();
  }, [state.view]);
  useEffect(() => {
    if (state.view === "new") {
      setName("");
      setFolder("");
      setError("");
    }
  }, [state.view]);
  async function choose(create: boolean) {
    try {
      const path = await chooseFolder(bridge);
      if (!path) return;
      if (create) setFolder(path);
      else await controller.open({ path, name: path.split(/[\\/]/).at(-1) ?? path });
    } catch (e) {
      setError(messageOf(e));
    }
  }
  // The card is compact while a project opens or migrates, and when a migration cannot start or stopped.
  const blocked = state.view === "migrate" && (state.migration?.blockers.length ?? 0) > 0;
  const compact = state.view === "loading" || state.view === "migrating" || blocked;
  const heading =
    state.view === "migrate" && state.migration ? migrateHeading(state.migration) : undefined;
  const completed = state.stages.filter(
    (s) => s.status === "loaded" || s.status === "unavailable",
  ).length;
  return (
    <dialog
      ref={dialog}
      className={`dialog startup-dialog${compact ? " is-loading" : ""}`}
      id="startup"
      aria-labelledby={compact ? "load-name" : "dialog-title"}
      {...(compact ? {} : { "aria-describedby": "dialog-description" })}
      onCancel={(e) => e.preventDefault()}
    >
      <section className="proposed-surface" aria-label="Proposed startup surface">
        <button
          className="btn btn-ghost btn-icon btn-sm dialog-close"
          type="button"
          aria-label="Close"
          title="Close"
          onClick={() => void controller.cancel()}
        >
          <Icon name="x" />
        </button>
        <header className="dialog-top">
          <div className="grow">
            <h2 className="dialog-title" id="dialog-title">
              {state.view === "new"
                ? "New project"
                : state.view === "loading"
                  ? "Loading project"
                  : (heading?.title ?? "Choose a project")}
            </h2>
            <p className="meta" id="dialog-description">
              {state.view === "selector"
                ? current
                  ? "Your last project is open. Continue or choose another project."
                  : "Open or create a project to start working."
                : state.view === "loading"
                  ? "The workspace opens only after all four stages complete."
                  : heading
                    ? heading.description
                    : "Choose the project name and location."}
            </p>
          </div>
        </header>
        <div id="dialog-body">
          {state.view === "selector" && (
            <>
              <div className="selector-grid">
                <section className="recent-section" aria-labelledby="selector-recents">
                  <h3 className="block-title" id="selector-recents">
                    Recent projects
                  </h3>
                  <div className="selector-actions">
                    <button
                      className="btn btn-primary"
                      type="button"
                      onClick={() => controller.show("new")}
                    >
                      <Icon name="plus" />
                      New project…
                    </button>
                    <button className="btn" type="button" onClick={() => void choose(false)}>
                      <Icon name="folder-open" />
                      Open project…
                    </button>
                  </div>
                  <Recents
                    projects={state.session?.recent ?? []}
                    open={(p) => void controller.open(p)}
                  />
                </section>
                <section className="current-section">
                  <span className="chip">{current ? "Restored project" : "No project open"}</span>
                  <h3>{current?.name ?? "Start your research"}</h3>
                  <p className="meta mono">
                    {current?.path ?? "Create a project or open a folder."}
                  </p>
                  {current && (
                    <button
                      className="btn btn-primary"
                      type="button"
                      onClick={() => void controller.cancel()}
                    >
                      Continue current project
                    </button>
                  )}
                  <p className="meta">
                    Switching projects keeps the current workspace until the next project is ready.
                  </p>
                </section>
              </div>
              <footer className="dialog-bottom meta">
                project.yaml describes metadata and locations. Research content stays in its
                existing files.
              </footer>
            </>
          )}
          {state.view === "new" && (
            <form
              className="form-view"
              id="new-project"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = name.trim();
                const invalid = !trimmed
                  ? "Enter a project name."
                  : trimmed === "." ||
                      trimmed === ".." ||
                      /[\\/:*?"<>|]/.test(trimmed) ||
                      [...trimmed].some((c) => c.charCodeAt(0) < 32)
                    ? "Use a project name without path separators or reserved filename characters."
                    : state.session?.recent.some(
                          (p) => p.name.toLowerCase() === trimmed.toLowerCase(),
                        )
                      ? "Choose a different name; this project is already listed."
                      : !folder
                        ? "Choose a parent folder."
                        : "";
                setError(invalid);
                if (!invalid) void controller.create(folder, trimmed);
              }}
            >
              <label className="field-label" htmlFor="name">
                Project name
              </label>
              <input
                className="input"
                id="name"
                name="name"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-describedby="form-error"
                aria-invalid={!!error && !error.includes("folder")}
                autoComplete="off"
              />
              <label className="field-label" htmlFor="folder-path">
                Parent folder
              </label>
              <input
                className="input mono"
                id="folder-path"
                readOnly
                value={folder}
                placeholder="Choose a folder"
                aria-describedby="form-error"
              />
              <div className="card-actions">
                <button className="btn" type="button" onClick={() => void choose(true)}>
                  Choose folder…
                </button>
              </div>
              <p className="meta descriptor-note">
                The project descriptor tracks metadata and locations; libraries, results, comments
                and keywords stay in their existing files.
              </p>
              <p id="form-error" className="error" role="alert">
                {error}
              </p>
              <div className="card-actions">
                <button className="btn" type="button" onClick={() => controller.show("selector")}>
                  Back
                </button>
                <button className="btn btn-primary" type="submit">
                  Create project
                </button>
              </div>
            </form>
          )}
          {state.view === "loading" && (
            <div className="load-view">
              <h2 className="load-name" id="load-name">
                {state.target?.name}
              </h2>
              {state.error === undefined ? (
                <>
                  <div
                    className="progress"
                    role="progressbar"
                    aria-label={`Opening ${state.target?.name ?? ""}`}
                    aria-valuemin={0}
                    aria-valuemax={4}
                    aria-valuenow={completed}
                    aria-valuetext={`${completed} of 4`}
                  >
                    <span style={{ width: `${completed * 25}%` }} />
                  </div>
                  <p role="status" className="load-step">
                    <span>{completed === 4 ? "Ready" : phases[completed]?.[1]}</span>
                    <span className="load-count">{completed} / 4</span>
                  </p>
                </>
              ) : (
                <>
                  <p role="alert" className="load-failed">
                    Could not open this project
                  </p>
                  <p className="meta load-reason">{state.error}</p>
                </>
              )}
              <div className="card-actions">
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => void controller.cancel()}
                >
                  Cancel
                </button>
                {state.error !== undefined && (
                  <button
                    className="btn btn-primary"
                    type="button"
                    onClick={() => void controller.retry()}
                  >
                    Retry
                  </button>
                )}
              </div>
            </div>
          )}
          {state.view === "migrate" && state.migration && !blocked && (
            <MigrateConfirm migration={state.migration} controller={controller} />
          )}
          {(state.view === "migrating" || blocked) && (
            <MigrateCard state={state} controller={controller} />
          )}
          {state.view !== "loading" &&
            state.view !== "migrating" &&
            (state.error || (state.view !== "new" && error)) && (
              <p className="error" role="alert">
                {state.error ?? error}
              </p>
            )}
        </div>
      </section>
    </dialog>
  );
}
