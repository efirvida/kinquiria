import { Trans, useLingui } from "@lingui/react/macro";
import { HREF } from "../../route";
import { MenuButton } from "../../ui/ContextMenu";
import { Icon } from "../../ui/Icon";
import { newMenu } from "./menus";
import { type NotebookFile, notebookName } from "./types";

/**
 * The side panel of Analysis (analysis.html): what the project has to run, one list for each kind of document. Notebooks are the only
 * kind today; scripts (ADR-0073) are another list above this one, with their own row in the menu of "New".
 */
export function SidePanel({
  notebooks,
  active,
  error,
  waiting,
  onSelect,
  onCreate,
}: {
  notebooks: readonly NotebookFile[] | undefined;
  active: string | undefined;
  error: string | undefined;
  /** Whether the agent wrote a cell of this notebook that has not run. */
  waiting(notebook: NotebookFile): boolean;
  onSelect(path: string): void;
  onCreate(): void;
}) {
  const { t } = useLingui();
  return (
    <aside className="sidepanel" aria-label={t`Analysis side panel`}>
      <div className="panel-head">
        <h2 className="panel-title">
          <Trans>Analysis</Trans>
        </h2>
        <MenuButton
          className="btn btn-ghost btn-icon btn-sm"
          menu={t`New`}
          label={t`New`}
          title={t`New`}
          items={() => newMenu(onCreate)}
        >
          <Icon name="plus" />
        </MenuButton>
      </div>
      <div className="panel-body">
        <div className="panel-section">
          <div className="section-label">
            <Trans>Notebooks</Trans>
          </div>
          {error !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {error}
            </p>
          )}
          {notebooks !== undefined && notebooks.length === 0 && (
            <p className="empty">
              <Trans>This project has no notebooks yet.</Trans>
            </p>
          )}
          <ul className="tree" aria-label={t`Notebooks`}>
            {(notebooks ?? []).map((notebook) => (
              <li key={notebook.path}>
                <a
                  className="tree-row"
                  href={HREF.notebook}
                  aria-current={notebook.path === active ? "page" : undefined}
                  title={notebook.problem ?? notebook.path}
                  onClick={(event) => {
                    event.preventDefault();
                    onSelect(notebook.path);
                  }}
                >
                  <Icon name="notebook" />
                  <span className="label">{notebookName(notebook.path)}</span>
                  {notebook.problem !== undefined ? (
                    <span className="trail">
                      <span className="badge-count">
                        <Trans>unreadable</Trans>
                      </span>
                    </span>
                  ) : (
                    waiting(notebook) && (
                      <span className="trail">
                        <span
                          className="ico-box"
                          title={t`The agent wrote a cell that has not run`}
                        >
                          <Icon name="sparkle" size="sm" className="ico-agent" />
                        </span>
                      </span>
                    )
                  )}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
}
