import { Icon } from "../../ui/Icon";
import type { KernelState } from "./chrome";
import { JobsCard } from "./JobsCard";
import { KernelCard } from "./KernelCard";
import { type KernelInfo, type NotebookFile, notebookName } from "./types";

/** The notebooks of the project, the open notebook's kernel and the jobs. */
export function SidePanel({
  notebooks,
  active,
  error,
  kernel,
  kernelInfo,
  interruptible,
  restartBlocked,
  onSelect,
  onCreate,
  onInterrupt,
  onRestart,
}: {
  notebooks: readonly NotebookFile[] | undefined;
  active: string | undefined;
  error: string | undefined;
  kernel: KernelState | undefined;
  kernelInfo: KernelInfo | undefined;
  interruptible: boolean;
  restartBlocked: string | undefined;
  onSelect(path: string): void;
  onCreate(): void;
  onInterrupt(): void;
  onRestart(): void;
}) {
  return (
    <aside className="sidepanel" aria-label="Notebooks side panel">
      <div className="panel-head">
        <h2 className="panel-title">Notebooks</h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="New notebook"
          title="New notebook"
          onClick={onCreate}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div className="panel-body">
        <div className="panel-section">
          <div className="section-label">
            In this project<span className="count">{notebooks?.length ?? 0}</span>
          </div>
          {error !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {error}
            </p>
          )}
          {notebooks !== undefined && notebooks.length === 0 && (
            <p className="empty">This project has no notebooks yet.</p>
          )}
          <div className="tree" role="tree" aria-label="Notebooks">
            {(notebooks ?? []).map((notebook) => (
              <div key={notebook.path} role="none">
                <button
                  className="tree-row"
                  type="button"
                  role="treeitem"
                  aria-level={1}
                  aria-selected={notebook.path === active}
                  title={notebook.problem ?? notebook.path}
                  onClick={() => onSelect(notebook.path)}
                >
                  <Icon name="notebook" />
                  <span className="label">{notebookName(notebook.path)}</span>
                  {notebook.problem !== undefined && (
                    <span className="trail">
                      <span className="badge-count">unreadable</span>
                    </span>
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
      <KernelCard
        info={kernelInfo}
        state={kernel}
        interruptible={interruptible}
        restartBlocked={restartBlocked}
        onInterrupt={onInterrupt}
        onRestart={onRestart}
      />
      <JobsCard />
    </aside>
  );
}
