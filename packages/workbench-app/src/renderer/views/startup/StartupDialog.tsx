import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { desktop } from "../../bridge/native";
import { goFile } from "../../route";
import { Icon } from "../../ui/Icon";
import { baseName, dirName, shortPath } from "../../ui/paths";
import { Begin } from "./Begin";
import type { createStartup, Recent, StartupState } from "./controller";
import { MigrateCard, MigrateConfirm, useMigrateHeading } from "./Migrate";
import { holdsText, openedText } from "./recent";

export type StartupController = ReturnType<typeof createStartup>;

/** Asks for a folder with the system's dialog, and opens it as a project. */
export function useOpenFolder(controller: StartupController, failed?: (reason: string) => void) {
  const bridge = useBridge();
  return () =>
    void desktop(bridge)
      .request("dialog.chooseFolder", {})
      .then((path) => {
        if (path) return controller.open({ path, name: baseName(path.replaceAll("\\", "/")) });
      })
      .catch((error: unknown) => failed?.(messageOf(error)));
}

/** Asks where to put a copy of the example, and opens it at the page that says what is in it (ADR-0102). */
export function useOpenExample(controller: StartupController) {
  const bridge = useBridge();
  return () =>
    void desktop(bridge)
      .request("dialog.chooseFolder", {})
      .then(async (folder) => {
        if (folder && (await controller.openExample(folder))) goFile("README.md");
      })
      .catch(() => undefined);
}

/** Asks for a file somebody sent to review, and opens it as a project of its own (ADR-0086). */
export function useOpenReview(controller: StartupController) {
  const bridge = useBridge();
  return () =>
    void desktop(bridge)
      .request("dialog.chooseReview", {})
      .then((file) => {
        if (file) return controller.openReview(file);
      })
      .catch(() => undefined);
}

/** The projects of before. Welcome says what each held and when it was open; the switcher only names them. */
export function Recents({
  projects,
  home,
  full = false,
  open,
}: {
  projects: readonly Recent[];
  home: string | undefined;
  full?: boolean;
  open(project: Recent): void;
}) {
  const { t } = useLingui();
  return (
    <ul className="recents card" aria-label={t`Recent projects`}>
      {projects.map((project) => {
        const holds = holdsText(project.holds);
        return (
          <li key={project.path}>
            <button className="recent-row" type="button" onClick={() => open(project)}>
              <Icon name="folder" size="lg" className="recent-ico" />
              <span className="recent-main">
                <span className="recent-name">{project.name}</span>
                <span className="recent-path mono">{shortPath(project.path, home)}</span>
              </span>
              {full && (
                <span className="recent-meta">
                  {holds !== undefined && <span className="recent-sum">{holds}</span>}
                  {project.openedAt !== undefined && (
                    <span className="recent-when">{openedText(project.openedAt)}</span>
                  )}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function NewProject({ state, controller }: { state: StartupState; controller: StartupController }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { session, target } = state;
  // The folder was taken: what was written is still here to be changed.
  const again = state.code === "project_exists" ? target : undefined;
  const [name, setName] = useState(again?.name ?? "");
  // Beside the last project; the home folder when there is none.
  const [folder, setFolder] = useState(
    again
      ? dirName(again.path)
      : session?.recent[0]
        ? dirName(session.recent[0].path)
        : (session?.home ?? ""),
  );
  const [error, setError] = useState<{ at: "name" | "folder"; text: string } | undefined>(
    again
      ? {
          at: "name",
          text: t`There is already a folder with this name there. To work on what it has, use Open project.`,
        }
      : undefined,
  );
  const input = useRef<HTMLInputElement>(null);
  const choose = async () => {
    try {
      const path = await desktop(bridge).request("dialog.chooseFolder", {});
      if (path) setFolder(path);
    } catch (failure) {
      setError({ at: "folder", text: messageOf(failure) });
    }
  };
  const made = `${shortPath(folder, session?.home).replace(/[\\/]$/, "")}/${name.trim()}`;
  return (
    <form
      className="form-view"
      id="new-project"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const typed = name.trim();
        const wrong =
          typed === ""
            ? t`Give the project a name.`
            : typed === "." ||
                typed === ".." ||
                /[\\/:*?"<>|]/.test(typed) ||
                [...typed].some((char) => char.charCodeAt(0) < 32)
              ? t`Use a name without these characters: \\ / : * ? " < > |`
              : undefined;
        setError(wrong === undefined ? undefined : { at: "name", text: wrong });
        if (wrong !== undefined) input.current?.focus();
        else void controller.create(folder, typed);
      }}
    >
      <label className="field-label" htmlFor="name">
        <Trans>Name</Trans>
      </label>
      <input
        className="input"
        id="name"
        ref={input}
        maxLength={80}
        autoComplete="off"
        aria-describedby="form-error"
        aria-invalid={error?.at === "name" || undefined}
        data-first=""
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <label className="field-label" htmlFor="folder-path">
        <Trans>Folder</Trans>
      </label>
      <div className="folder-line">
        <input
          className="input mono"
          id="folder-path"
          readOnly
          value={shortPath(folder, session?.home)}
          title={folder}
        />
        <button className="btn" type="button" onClick={() => void choose()}>
          <Trans>Change…</Trans>
        </button>
      </div>
      {name.trim() !== "" && (
        <p className="field-help">
          <Trans>It will be the folder {made}</Trans>
        </p>
      )}
      <p id="form-error" className="error" role="alert">
        {error?.text}
      </p>
      <div className="card-actions">
        <button className="btn" type="button" onClick={() => void controller.cancel()}>
          <Trans>Cancel</Trans>
        </button>
        <button className="btn btn-primary" type="submit">
          <Trans>Create project</Trans>
        </button>
      </div>
    </form>
  );
}

function Selector({ state, controller }: { state: StartupState; controller: StartupController }) {
  const [error, setError] = useState<string>();
  const openFolder = useOpenFolder(controller, setError);
  const openExample = useOpenExample(controller);
  const openReview = useOpenReview(controller);
  const { session } = state;
  const others = (session?.recent ?? []).filter((p) => p.path !== session?.active?.path);
  const wrong = state.error ?? error;
  return (
    <div className="form-view">
      {others.length > 0 && (
        <Recents
          projects={others}
          home={session?.home}
          open={(project) => void controller.open(project)}
        />
      )}
      {wrong !== undefined && (
        <p className="error" role="alert">
          {wrong}
        </p>
      )}
      <div className="card-actions">
        <button className="btn" type="button" onClick={() => controller.show("new")}>
          <Icon name="plus" />
          <Trans>New project…</Trans>
        </button>
        <button className="btn" type="button" onClick={openFolder}>
          <Icon name="folder-open" />
          <Trans>Open project…</Trans>
        </button>
        <button className="btn btn-ghost" type="button" onClick={openExample}>
          <Trans>Open an example…</Trans>
        </button>
        <button className="btn btn-ghost" type="button" onClick={openReview}>
          <Trans>Open a review copy…</Trans>
        </button>
      </div>
    </div>
  );
}

const DESCRIPTION = <span className="mono">.kinquiria/project.yaml</span>;

/** Why a project did not open. An error in its description is said with the line, and the file can be opened. */
function Reason({ error }: { error: string }) {
  const line = /at line (\d+)/.exec(error)?.[1];
  const detail = /^project\.yaml:? (.*)$/s.exec(error)?.[1];
  if (line !== undefined)
    return (
      <Trans>
        Its description, {DESCRIPTION}, has an error in line {line}. Nothing was changed.
      </Trans>
    );
  if (detail !== undefined)
    return (
      <Trans>
        Its description, {DESCRIPTION}, has an error: {detail}. Nothing was changed.
      </Trans>
    );
  return error;
}
const inDescription = (state: StartupState) =>
  state.code === "invalid_project" && /at line \d+|^project\.yaml/.test(state.error ?? "");

function Opening({ state, controller }: { state: StartupState; controller: StartupController }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const name = state.target?.name ?? "";
  const path = state.target?.path;
  const stages = [t`Libraries`, t`Searches`, t`Comments`, t`Keywords`];
  const done = state.stages.filter(
    (stage) => stage.status === "loaded" || stage.status === "unavailable",
  ).length;
  const cancel = (className: string) => (
    <button className={className} type="button" onClick={() => void controller.cancel()}>
      <Trans>Cancel</Trans>
    </button>
  );
  return (
    <div className="load-view">
      <h2 className="load-name" id="load-name">
        {name}
      </h2>
      {state.error === undefined ? (
        <>
          <div
            className="progress"
            role="progressbar"
            aria-label={t`Opening ${name}`}
            aria-valuemin={0}
            aria-valuemax={4}
            aria-valuenow={done}
            aria-valuetext={t`${done} of 4`}
          >
            <span style={{ width: `${done * 25}%` }} />
          </div>
          <p role="status" className="load-step">
            <span>{stages[done] ?? t`Ready`}</span>
            <span className="load-count">{done} / 4</span>
          </p>
          <div className="card-actions">{cancel("btn btn-ghost")}</div>
        </>
      ) : (
        <>
          <p role="alert" className="load-failed">
            <Trans>This project could not be opened</Trans>
          </p>
          <p className="meta load-reason">
            <Reason error={state.error} />
          </p>
          <div className="card-actions">
            {cancel("btn")}
            {inDescription(state) && path !== undefined && (
              <button
                className="btn"
                type="button"
                onClick={() =>
                  void desktop(bridge)
                    .request("shell.openDescription", { project: path })
                    .catch(() => undefined)
                }
              >
                <Trans>Open the file</Trans>
              </button>
            )}
            <button
              className="btn btn-primary"
              type="button"
              data-first=""
              onClick={() => void controller.retry()}
            >
              <Trans>Try again</Trans>
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The dialogs of a project: new, switch, opening, could not open, and updating an earlier one (welcome.js of the mockups). */
export function StartupDialog({
  state,
  controller,
}: {
  state: StartupState;
  controller: StartupController;
}) {
  const { t } = useLingui();
  const dialog = useRef<HTMLDialogElement>(null);
  const { view, migration, look, session } = state;
  const migrate = useMigrateHeading(view === "migrate" ? migration : undefined);
  const blocked = view === "migrate" && (migration?.blockers.length ?? 0) > 0;
  const small = view === "loading" || view === "migrating" || blocked;
  const here = session?.active?.name;
  const head: { title: string; description?: string } | undefined = small
    ? undefined
    : view === "new"
      ? {
          title: t`New project`,
          description: t`A project is a folder on this computer. Your files stay in it.`,
        }
      : view === "selector"
        ? here === undefined
          ? { title: t`Open project` }
          : {
              title: t`Switch project`,
              description: t`${here} stays open until the next one is ready.`,
            }
        : view === "begin" && look
          ? {
              title: t`Start a project in this folder?`,
              description: shortPath(look.path, session?.home),
            }
          : migrate;
  const failed = state.error !== undefined;
  // Each view takes the focus as it is shown: its first field, or the answer that is expected.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a view, and its failure, are the reasons to move the focus.
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (view === "closed") {
      if (el.open) el.close();
      return;
    }
    if (!el.open) el.showModal();
    const body = el.querySelector("#dialog-body");
    (
      body?.querySelector<HTMLElement>("[data-first]") ??
      body?.querySelector<HTMLElement>("button, input")
    )?.focus();
  }, [view, failed]);
  let body: ReactNode;
  if (view === "new") body = <NewProject state={state} controller={controller} />;
  else if (view === "selector") body = <Selector state={state} controller={controller} />;
  else if (view === "begin" && look) body = <Begin look={look} controller={controller} />;
  else if (view === "loading") body = <Opening state={state} controller={controller} />;
  else if (view === "migrating" || blocked)
    body = <MigrateCard state={state} controller={controller} />;
  else if (view === "migrate" && migration)
    body = <MigrateConfirm migration={migration} controller={controller} />;
  return (
    <dialog
      ref={dialog}
      className={`dialog startup-dialog${small ? " is-loading" : ""}`}
      id="startup"
      aria-labelledby={small ? "load-name" : "dialog-title"}
      // Escape does not close it (identity.md, Modals). To refuse `cancel` is not enough: the browser closes it the second time.
      onKeyDown={(event) => event.key === "Escape" && event.preventDefault()}
      onCancel={(event) => event.preventDefault()}
    >
      <button
        className="btn btn-ghost btn-icon btn-sm dialog-close"
        type="button"
        aria-label={t`Close`}
        title={t`Close`}
        onClick={() => void controller.cancel()}
      >
        <Icon name="x" />
      </button>
      <header className="dialog-top">
        <div className="grow">
          <h2 className="dialog-title" id="dialog-title">
            {head?.title}
          </h2>
          <p className="meta" id="dialog-description" hidden={head?.description === undefined}>
            {head?.description}
          </p>
        </div>
      </header>
      <div id="dialog-body">{body}</div>
    </dialog>
  );
}
