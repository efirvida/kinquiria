import { Trans, useLingui } from "@lingui/react/macro";
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { baseName, type NotebookFile, notebookName } from "../../outputs/types";
import { HREF } from "../../route";
import { Failure } from "../../ui/Failure";
import { FileIcon } from "../../ui/FileIcon";
import { Icon } from "../../ui/Icon";
import { Menu, MenuButton, type MenuPoint } from "../../ui/Menu";
import { NameField } from "../files/NameField";
import { documentMenu, newMenu } from "./placeMenus";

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
  busy,
  onRename,
  onShowInFiles,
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
  /** Its code is running: it keeps its name until that ends. */
  busy(path: string): boolean;
  /** Gives it the name that was typed; answers its new path, or why it could not be. */
  onRename(
    path: string,
    name: string,
  ): Promise<{ readonly path: string } | { readonly error: string }>;
  onShowInFiles(path: string): void;
}) {
  const { t } = useLingui();
  const panel = useRef<HTMLElement>(null);
  const [menu, setMenu] = useState<{ path: string; at: MenuPoint; from: HTMLElement }>();
  const [renaming, setRenaming] = useState<string>();
  /** The keyboard goes back to the row of the document, which its list may still be about to show. */
  const back = useRef<string>(undefined);
  useEffect(() => {
    if (back.current === undefined || renaming !== undefined) return;
    const row = panel.current?.querySelector<HTMLElement>(
      `[data-path="${CSS.escape(back.current)}"]`,
    );
    if (row === null || row === undefined) return;
    row.focus();
    back.current = undefined;
  });
  const settle = (path: string) => {
    back.current = path;
    setRenaming(undefined);
  };
  const nameOf = (path: string) => (
    <NameField
      key={path}
      row="list"
      label={t`Rename ${baseName(path)}`}
      value={baseName(path)}
      help={t`Enter to rename, Esc to cancel`}
      onSubmit={async (name) => {
        const answer = await onRename(path, name);
        if ("error" in answer) return answer.error;
        settle(answer.path);
        return undefined;
      }}
      onCancel={() => settle(path)}
      onLeave={() => setRenaming(undefined)}
    />
  );
  const row = (path: string, title = path) => ({
    className: "tree-row",
    href: HREF.notebook,
    "aria-current": path === active && page === undefined ? ("page" as const) : undefined,
    title,
    "data-path": path,
    onClick: (event: MouseEvent) => {
      event.preventDefault();
      onSelect(path);
    },
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      event.preventDefault();
      setMenu({ path, at: { x: event.clientX, y: event.clientY }, from: event.currentTarget });
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "F2" || busy(path)) return;
      event.preventDefault();
      setRenaming(path);
    },
  });
  return (
    <aside className="sidepanel" aria-label={t`Analysis side panel`} ref={panel}>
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
            {(scripts ?? []).map(({ path }) =>
              path === renaming ? (
                nameOf(path)
              ) : (
                <li key={path}>
                  <a {...row(path)}>
                    <FileIcon name={path} />
                    <span className="label">{baseName(path)}</span>
                  </a>
                </li>
              ),
            )}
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
            {(notebooks ?? []).map((notebook) =>
              notebook.path === renaming ? (
                nameOf(notebook.path)
              ) : (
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
              ),
            )}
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
                    <Trans>Kept results</Trans>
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
      {menu !== undefined && (
        <Menu
          key={`${menu.at.x} ${menu.at.y}`}
          label={t`Script or notebook`}
          rows={documentMenu({
            busy: busy(menu.path),
            rename: () => setRenaming(menu.path),
            show: () => onShowInFiles(menu.path),
          })}
          at={menu.at}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus) menu.from.focus();
          }}
        />
      )}
    </aside>
  );
}
