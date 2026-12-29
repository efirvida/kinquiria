import { Trans, useLingui } from "@lingui/react/macro";
import type { MouseEvent, ReactNode } from "react";
import { baseName, type NotebookFile, notebookName } from "../../outputs/types";
import { HREF } from "../../route";
import { Failure } from "../../ui/Failure";
import { FileIcon } from "../../ui/FileIcon";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { newMenu } from "./placeMenus";

/**
 * The side panel of Analysis (analysis.html): what the project has to run, one list for each kind of document (ADR-0073 decision 1).
 */
export function SidePanel({
  scripts,
  notebooks,
  active,
  error,
  waiting,
  page,
  place,
  onSelect,
  onCreate,
}: {
  scripts: readonly { readonly path: string }[] | undefined;
  notebooks: readonly NotebookFile[] | undefined;
  active: string | undefined;
  error: string | undefined;
  /** Whether the agent wrote a cell of this notebook that has not run. */
  waiting(notebook: NotebookFile): boolean;
  /** The page shown in the place of a document. */
  page: "kept-results" | "deposit" | undefined;
  /** Where the analysis is, and the way to another place. */
  place: ReactNode;
  onSelect(path: string): void;
  /** Makes a new script or a new notebook, and opens it. */
  onCreate: { script(): void; notebook(): void };
}) {
  const { t } = useLingui();
  const row = (path: string, title = path) => ({
    className: "tree-row",
    href: HREF.notebook,
    "aria-current": path === active && page === undefined ? ("page" as const) : undefined,
    title,
    onClick: (event: MouseEvent) => {
      event.preventDefault();
      onSelect(path);
    },
  });
  return (
    <aside className="sidepanel" aria-label={t`Analysis side panel`}>
      <div className="panel-head">
        <h2 className="panel-title">
          <Trans>Analysis</Trans>
        </h2>
        <MenuButton
          commands={t`Analysis`}
          look="analysis"
          className="btn btn-ghost btn-icon btn-sm"
          label={t`New`}
          name={t`New`}
          title={t`New`}
          rows={() => newMenu(onCreate)}
        >
          <Icon name="plus" />
        </MenuButton>
      </div>
      {place}
      <div className="panel-body">
        {error !== undefined && <Failure>{error}</Failure>}
        <div className="panel-section">
          <div className="section-label">
            <Trans>Scripts</Trans>
          </div>
          {scripts !== undefined && scripts.length === 0 && (
            <p className="empty">
              <Trans>This project has no scripts yet.</Trans>
            </p>
          )}
          <ul className="tree" aria-label={t`Scripts`}>
            {(scripts ?? []).map(({ path }) => (
              <li key={path}>
                <a {...row(path)}>
                  <FileIcon name={path} />
                  <span className="label">{baseName(path)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel-section">
          <div className="section-label">
            <Trans>Notebooks</Trans>
          </div>
          {notebooks !== undefined && notebooks.length === 0 && (
            <p className="empty">
              <Trans>This project has no notebooks yet.</Trans>
            </p>
          )}
          <ul className="tree" aria-label={t`Notebooks`}>
            {(notebooks ?? []).map((notebook) => (
              <li key={notebook.path}>
                <a {...row(notebook.path, notebook.problem ?? notebook.path)}>
                  <FileIcon name={notebook.path} />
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
        <div className="panel-section">
          <div className="section-label">
            <Trans>Where it runs</Trans>
          </div>
          <ul className="tree" aria-label={t`Where it runs`}>
            <li>
              <a className="tree-row" href={HREF.environments}>
                <Icon name="layers" />
                <span className="label">
                  <Trans>Environments</Trans>
                </span>
              </a>
            </li>
            <li>
              <a className="tree-row" href={HREF.computers}>
                <Icon name="monitor" />
                <span className="label">
                  <Trans>Other computers</Trans>
                </span>
              </a>
            </li>
          </ul>
        </div>
        {(page !== undefined || (scripts?.length ?? 0) + (notebooks?.length ?? 0) > 0) && (
          <div className="panel-section">
            <div className="section-label">
              <Trans>Reproduce and share</Trans>
            </div>
            <ul className="tree" aria-label={t`Reproduce and share`}>
              <li>
                <a
                  className="tree-row"
                  href={HREF["kept-results"]}
                  aria-current={page === "kept-results" ? "page" : undefined}
                >
                  <Icon name="refresh" />
                  <span className="label">
                    <Trans>Run again and compare</Trans>
                  </span>
                </a>
              </li>
              <li>
                <a
                  className="tree-row"
                  href={HREF.deposit}
                  aria-current={page === "deposit" ? "page" : undefined}
                >
                  <Icon name="folder-open" />
                  <span className="label">
                    <Trans>Package to deposit</Trans>
                  </span>
                </a>
              </li>
            </ul>
          </div>
        )}
      </div>
    </aside>
  );
}
