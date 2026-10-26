import { useCallback, useEffect, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { goImport } from "../../route";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { TabPanel, type TabSpec, Tabs } from "../../ui/Tabs";
import { ColumnSummary } from "./ColumnSummary";
import { FileTree, type MenuRequest, TreeLegend } from "./FileTree";
import { FileViewer, hasOwnScroll } from "./FileViewer";
import { FolderMenu } from "./FolderMenu";
import { OpenFiles, PREFIX } from "./OpenFiles";
import type { Entry } from "./types";
import { useFile } from "./useFile";
import { useFileTree } from "./useFileTree";

const DOCK_TABS: readonly TabSpec<"summary">[] = [
  { id: "summary", label: "Column summary", icon: "bar-chart" },
];

/** A changed path names an open file when it is the file itself or a dir above it. */
const names = (changed: string, path: string): boolean =>
  changed === path || path.startsWith(`${changed}/`);

/** The Files activity: the project tree, the open files, and the column summary in the dock. */
export function FilesShell({ projectName }: { projectName: string | undefined }) {
  const tree = useFileTree();
  const [tabs, setTabs] = useState<readonly string[]>([]);
  const [active, setActive] = useState<string>();
  const [menu, setMenu] = useState<MenuRequest>();
  const file = useFile(active);

  const { refresh } = tree;
  const { reload } = file;
  useEvent("files.changed", ({ paths }) => {
    refresh(paths);
    if (active !== undefined && paths.some((path) => names(path, active))) reload();
  });

  const open = useCallback((entry: Entry) => {
    setTabs((current) => (current.includes(entry.path) ? current : [...current, entry.path]));
    setActive(entry.path);
  }, []);

  const close = useCallback(
    (path: string) => {
      const index = tabs.indexOf(path);
      const remaining = tabs.filter((candidate) => candidate !== path);
      setTabs(remaining);
      if (path === active) setActive(remaining[Math.min(index, remaining.length - 1)]);
    },
    [tabs, active],
  );

  // Ctrl+W (Cmd+W on a Mac) closes the tab being read, wherever the focus is in this view.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "w" && active) {
        event.preventDefault();
        close(active);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, close]);

  const closeMenu = useCallback(
    (restoreFocus: boolean) => {
      setMenu(undefined);
      if (restoreFocus) menu?.opener.focus();
    },
    [menu],
  );

  const toggle = (entry: Entry) =>
    tree.rows.find((row) => row.entry.path === entry.path)?.expanded
      ? tree.collapse(entry.path)
      : tree.expand(entry.path);

  const content = file.content;
  return (
    <>
      <aside className="sidepanel" aria-label="Files side panel">
        <div className="panel-head">
          <h2 className="panel-title">Files</h2>
        </div>
        <div className="panel-body">
          <div className="panel-section">
            <div className="section-label">{projectName ?? "Project"}</div>
            {tree.error !== undefined && (
              <p className="notice is-error" role="alert">
                <Icon name="alert" />
                {tree.error}
              </p>
            )}
            {tree.rows.length > 0 ? (
              <FileTree
                rows={tree.rows}
                selected={active}
                onToggle={toggle}
                onOpen={open}
                onMenu={setMenu}
              />
            ) : (
              tree.ready && <p className="empty">This project has no files yet.</p>
            )}
          </div>
        </div>
        <TreeLegend vcs={tree.vcs} />
      </aside>
      <main className="main" aria-label="File viewer">
        {active === undefined ? (
          <p className="empty">Open a file from the tree to read it here.</p>
        ) : (
          <>
            <OpenFiles paths={tabs} active={active} onSelect={setActive} onClose={close} />
            <TabPanel
              prefix={PREFIX}
              id={active}
              className="tab-fill"
              focusable={!hasOwnScroll(content)}
            >
              <FileViewer
                path={active}
                content={content}
                error={file.error}
                onClose={() => close(active)}
              />
            </TabPanel>
          </>
        )}
      </main>
      <aside className="dock" aria-label="Dock">
        <Tabs
          prefix="dock"
          label="Dock panels"
          tabs={DOCK_TABS}
          selected="summary"
          onSelect={() => undefined}
        />
        <div
          className="dock-body"
          role="tabpanel"
          id="panel-dock-summary"
          aria-labelledby="tab-dock-summary"
        >
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
          <section className="dock-scroll" aria-label="Columns of the open file" tabIndex={0}>
            {content?.kind === "csv" ? (
              <ColumnSummary content={content} />
            ) : (
              <p className="empty">Open a CSV file to see its column summary.</p>
            )}
          </section>
        </div>
      </aside>
      {menu && (
        <FolderMenu
          entry={menu.entry}
          x={menu.x}
          y={menu.y}
          onImport={() => goImport(menu.entry.path)}
          onCopy={() => {
            void copyText(menu.entry.path);
            closeMenu(true);
          }}
          onClose={closeMenu}
        />
      )}
    </>
  );
}
