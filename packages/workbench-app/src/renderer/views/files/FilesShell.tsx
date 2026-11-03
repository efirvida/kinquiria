import { useCallback, useEffect, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { goImport } from "../../route";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { TabPanel, type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable, unavailable } from "../../ui/Unavailable";
import { usePublishStatus } from "../../ui/viewStatus";
import { DockAgent } from "./DockAgent";
import { FileTree, type MenuRequest, TreeLegend } from "./FileTree";
import { FileViewer, hasOwnScroll } from "./FileViewer";
import { FolderMenu } from "./FolderMenu";
import { OpenFiles, PREFIX } from "./OpenFiles";
import { baseName, type Entry } from "./types";
import { useFile } from "./useFile";
import { useFileTree } from "./useFileTree";

type DockTab = "agent" | "review" | "claim";
const DOCK_TABS: readonly TabSpec<DockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

/** A changed path names an open file when it is the file itself or a dir above it. */
const names = (changed: string, path: string): boolean =>
  changed === path || path.startsWith(`${changed}/`);

/** The Files activity: the project tree, the open files, and the dock (files.html). */
export function FilesShell({ projectName }: { projectName: string | undefined }) {
  const tree = useFileTree();
  const [tabs, setTabs] = useState<readonly string[]>([]);
  const [active, setActive] = useState<string>();
  const [menu, setMenu] = useState<MenuRequest>();
  const file = useFile(active);
  const [dockTab, setDockTab] = useState<DockTab>("agent");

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
  const changed = tree.changes.modified + tree.changes.new;
  const status = {
    items:
      tree.vcs === "git"
        ? [
            {
              icon: "diff" as const,
              text: `${changed} changed`,
              title: `Files changed since the last snapshot: ${tree.changes.modified} modified, ${tree.changes.new} new`,
            },
          ]
        : [],
    end:
      content?.kind === "csv"
        ? [
            {
              text: `${content.totalRows} × ${content.columns.length}`,
              title: "Rows × columns",
            },
            { text: "UTF-8", title: "Encoding" },
            { text: "CSV", title: "File type" },
          ]
        : [],
  };
  usePublishStatus(status, JSON.stringify(status));
  return (
    <>
      <aside className="sidepanel" aria-label="Files side panel">
        <div className="panel-head">
          <h2 className="panel-title">Files</h2>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="New file"
            {...unavailable("Creating a file")}
          >
            <Icon name="file-plus" />
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="New folder"
            {...unavailable("Creating a folder")}
          >
            <Icon name="folder-plus" />
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="Refresh"
            title="Refresh"
            onClick={tree.reload}
          >
            <Icon name="refresh" />
          </button>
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
        <TreeLegend vcs={tree.vcs} changes={tree.changes} />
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
                key={active}
                path={active}
                content={content}
                error={file.error}
                onCopyPath={() => void copyText(active)}
              />
            </TabPanel>
          </>
        )}
      </main>
      <aside className="dock" aria-label="Dock">
        <Tabs<DockTab>
          prefix="dock"
          label="Dock panels"
          tabs={DOCK_TABS}
          selected={dockTab}
          onSelect={setDockTab}
        />
        {dockTab === "agent" ? (
          <DockAgent file={active === undefined ? undefined : baseName(active)} />
        ) : (
          <div
            className="dock-body"
            role="tabpanel"
            id={`panel-dock-${dockTab}`}
            aria-labelledby={`tab-dock-${dockTab}`}
          >
            <Unavailable title={dockTab === "review" ? "Review" : "Claim"}>
              {dockTab === "review"
                ? "Comments and threads on a file have no review sidecar server method."
                : "Claim bindings have no server method."}
            </Unavailable>
          </div>
        )}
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
