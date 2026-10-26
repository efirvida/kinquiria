import { Icon } from "../../ui/Icon";
import { type NotebookFile, notebookName } from "./types";

/** The notebooks of the project. */
export function SidePanel({
  notebooks,
  active,
  error,
  onSelect,
}: {
  notebooks: readonly NotebookFile[] | undefined;
  active: string | undefined;
  error: string | undefined;
  onSelect(path: string): void;
}) {
  return (
    <aside className="sidepanel" aria-label="Notebooks side panel">
      <div className="panel-head">
        <h2 className="panel-title">Notebooks</h2>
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
          <ul className="tree" aria-label="Notebooks">
            {(notebooks ?? []).map((notebook) => (
              <li key={notebook.path}>
                <button
                  className="tree-row"
                  type="button"
                  aria-current={notebook.path === active ? "true" : undefined}
                  title={notebook.problem ?? notebook.path}
                  onClick={() => onSelect(notebook.path)}
                >
                  <Icon name="notebook" />
                  <span className="label">{notebookName(notebook.path)}</span>
                  <span className="trail">
                    <span className="badge-count">
                      {notebook.problem === undefined ? `${notebook.cells} cells` : "unreadable"}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
}
