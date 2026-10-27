import type { WorkbenchBridge } from "@gentle-science/workbench-server/protocol";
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
  const completed = state.stages.filter(
    (s) => s.status === "loaded" || s.status === "unavailable",
  ).length;
  return (
    <dialog
      ref={dialog}
      className="dialog startup-dialog"
      id="startup"
      aria-labelledby="dialog-title"
      aria-describedby="dialog-description"
      onCancel={(e) => {
        e.preventDefault();
        void controller.cancel();
      }}
    >
      <section className="proposed-surface" aria-label="Proposed startup surface">
        <header className="dialog-top">
          <div className="grow">
            <h2 className="dialog-title" id="dialog-title">
              {state.view === "new"
                ? "New project"
                : state.view === "loading"
                  ? "Loading project"
                  : "Choose a project"}
            </h2>
            <p className="meta" id="dialog-description">
              {state.view === "selector"
                ? current
                  ? "Your last project is open. Continue or choose another project."
                  : "Open or create a project to start working."
                : state.view === "loading"
                  ? "The workspace opens only after all four stages complete."
                  : "Choose the project name and location."}
            </p>
          </div>
          <button
            className="btn btn-ghost"
            type="button"
            aria-label="Close project selector"
            onClick={() => void controller.cancel()}
          >
            Close · Esc
          </button>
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
                      Open folder…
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
              <h3>{state.target?.name}</h3>
              <p className="meta mono">{state.target?.path}</p>
              <p role="status" className="descriptor-note">
                {state.error ??
                  (completed === 4
                    ? "Ready to work."
                    : `Loading ${phases.find(([id]) => !state.stages.some((s) => s.stage === id && s.status !== "loading"))?.[1].toLowerCase() ?? "project"}…`)}
              </p>
              <div
                className="progress"
                role="progressbar"
                aria-label="Completed startup stages"
                aria-valuemin={0}
                aria-valuemax={4}
                aria-valuenow={completed}
                aria-valuetext={`${completed} of 4 stages complete`}
              >
                <span style={{ width: `${completed * 25}%` }} />
              </div>
              <ul className="phase-list">
                {phases.map(([id, label]) => {
                  const phase = state.stages.find((s) => s.stage === id);
                  return (
                    <li key={id}>
                      <span>{label}</span>
                      <span className={phase?.status === "loaded" ? "done" : ""}>
                        {phase?.status === "loaded"
                          ? "✓ Complete"
                          : phase?.status === "unavailable"
                            ? `Unavailable — ${phase.reason}`
                            : phase?.status === "loading"
                              ? state.error
                                ? "! Failed"
                                : "Loading"
                              : "Waiting"}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="meta">
                Metadata and saved records are prepared once for this workspace. PDF bodies and
                notebook kernels load when needed.
              </p>
              <p className="meta">
                {current
                  ? `Cancelling keeps ${current.name} open.`
                  : "Cancelling returns to Welcome."}
              </p>
              <div className="card-actions">
                <button className="btn" type="button" onClick={() => void controller.cancel()}>
                  Cancel
                </button>
                {state.error && (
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
          {state.view !== "loading" && (state.error || (state.view !== "new" && error)) && (
            <p className="error" role="alert">
              {state.error ?? error}
            </p>
          )}
        </div>
      </section>
    </dialog>
  );
}
