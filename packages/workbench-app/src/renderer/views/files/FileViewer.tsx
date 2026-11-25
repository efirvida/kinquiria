import { type ComponentType, lazy, type ReactNode, Suspense, useState } from "react";
import { ConflictCard } from "../../ui/ConflictCard";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { viewerFor } from "../../viewers";
import type { DocumentHandle, HostApi, ViewerDefinition, ViewerProps } from "../../viewers/types";
import { iconOf } from "./FileTree";
import { baseName, dirName } from "./types";

/** Each viewer is loaded once, the first time a file of its format is shown. */
const loaded = new Map<string, ComponentType<ViewerProps>>();
function componentOf(viewer: ViewerDefinition): ComponentType<ViewerProps> {
  let component = loaded.get(viewer.id);
  if (component === undefined) {
    component = lazy(viewer.load);
    loaded.set(viewer.id, component);
  }
  return component;
}

/** The viewer of one open file, chosen by its format through the registry; the host keeps the chrome around it. */
export function FileViewer({
  path,
  document,
  host,
  error,
  toolbar,
  searchHidden,
  onCopyPath,
}: {
  path: string;
  document: DocumentHandle | undefined;
  host: HostApi;
  error: string | undefined;
  /** What the open viewer put beside Copy path (the manuscript's mode switch and Build). */
  toolbar?: ReactNode;
  /** The viewer's own find is not drawn (its other mode has one of its own). */
  searchHidden?: boolean | undefined;
  onCopyPath(): void;
}) {
  const dir = dirName(path);
  const [query, setQuery] = useState("");
  const viewer =
    document === undefined ? undefined : viewerFor(document.format, document.read.viewer);
  const contributions = viewer && document ? viewer.contributions(document) : undefined;
  // Only the desktop app can hand a file to another application (main's `shell.openPath`).
  const native = window.workbench as unknown as
    | { request(method: "shell.openPath", params: { path: string }): Promise<boolean> }
    | undefined;
  const canOpenInSystem = native !== undefined;
  const onOpenInSystem = () => void native?.request("shell.openPath", { path });
  const Body = viewer === undefined ? undefined : componentOf(viewer);
  return (
    <>
      <header className="viewer-head">
        <Icon name={iconOf({ kind: "file", name: baseName(path) })} size="lg" />
        <div className="grow">
          <h1 className="viewer-title">
            {dir !== "" && <span className="muted">{dir}/</span>}
            {baseName(path)}
            {document?.dirty && (
              <span className="mod-dot is-head" title="Unsaved changes" aria-hidden="true" />
            )}
          </h1>
          {contributions && (
            <p className="meta viewer-meta">
              {contributions.meta.map((part) => (
                <span key={part}>{part}</span>
              ))}
            </p>
          )}
        </div>
        {contributions?.search && searchHidden !== true && (
          <div className="field find">
            <Icon name="search" />
            <input
              className="input"
              type="search"
              placeholder={contributions.search.placeholder}
              aria-label={contributions.search.label}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        )}
        {toolbar}
        <button
          className="btn btn-icon btn-ghost"
          type="button"
          aria-label="Copy path"
          title="Copy path"
          onClick={onCopyPath}
        >
          <Icon name="copy" />
        </button>
        {contributions?.save && (
          // files-text.html: Save is drawn for a text file, and drawn unavailable, with its reason, for one it cannot edit.
          <button
            className="btn btn-primary"
            type="button"
            title={
              !contributions.save.editable
                ? contributions.save.reason
                : document?.dirty
                  ? "Save (Ctrl+S)"
                  : "Nothing to save: no changes since the last save"
            }
            // Save is for a file that has changes: with none it is drawn unavailable, and says why (owner, 2026-11-25).
            aria-disabled={contributions.save.editable && document?.dirty ? undefined : true}
            onClick={() => {
              if (contributions.save?.editable && document?.dirty) void document.save();
            }}
          >
            <Icon name="check" />
            Save <kbd>Ctrl+S</kbd>
          </button>
        )}
        {contributions?.actions.map((action) => (
          <button
            className={action.system ? "btn" : "btn btn-primary"}
            type="button"
            key={action.label}
            {...(action.system && canOpenInSystem
              ? { title: "Open in the system application", onClick: onOpenInSystem }
              : action.system
                ? {
                    "aria-disabled": true,
                    title:
                      "Needs the desktop app: the browser cannot open a file in another application",
                  }
                : unavailable(action.feature))}
          >
            <Icon name={action.icon} />
            {action.label}
          </button>
        ))}
      </header>
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
      {document?.failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {document.failure}
        </p>
      )}
      {document?.conflict && (
        <ConflictCard
          busy={document.saving}
          onReload={() => void document.reload()}
          onOverwrite={() => void document.save(document.conflict?.revision)}
        />
      )}
      {document === undefined && error === undefined && <p className="empty">Reading…</p>}
      {document && viewer && Body && (
        <Suspense fallback={null}>
          <Body document={document} mode={viewer.modes[0]?.id ?? ""} host={host} find={query} />
        </Suspense>
      )}
    </>
  );
}
