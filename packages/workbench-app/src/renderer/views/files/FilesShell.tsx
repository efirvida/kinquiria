import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBridge, useEvent } from "../../bridge/bridge";
import { goImport } from "../../route";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { TabPanel, type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable, unavailable } from "../../ui/Unavailable";
import { usePublishStatus } from "../../ui/viewStatus";
import { viewerFor } from "../../viewers";
import type { HostApi } from "../../viewers/types";
import { DockAgent } from "./DockAgent";
import { FileTree, type MenuRequest, TreeLegend } from "./FileTree";
import { FileViewer } from "./FileViewer";
import { FolderMenu } from "./FolderMenu";
import { OpenFiles, PREFIX } from "./OpenFiles";
import { baseName, type Entry } from "./types";
import { useDocuments, useFile } from "./useFile";
import { useFileTree } from "./useFileTree";

type DockTab = "agent" | "review" | "claim";
const DOCK_TABS: readonly TabSpec<DockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

/** The Files activity: the project tree, the open files, and the dock (files.html). */
export function FilesShell({ projectName }: { projectName: string | undefined }) {
  const tree = useFileTree();
  const [tabs, setTabs] = useState<readonly string[]>([]);
  const [active, setActive] = useState<string>();
  const [menu, setMenu] = useState<MenuRequest>();
  const bridge = useBridge();
  const documents = useDocuments();
  const file = useFile(documents, active);
  const [caret, setCaret] = useState<{ path: string; line: number; column: number }>();
  const activeRef = useRef(active);
  activeRef.current = active;
  const host = useMemo<HostApi>(
    () => ({
      request: (m, p) => bridge.request(m, p),
      publishSelection: (selection) =>
        setCaret(
          selection === undefined || activeRef.current === undefined
            ? undefined
            : { path: activeRef.current, ...selection },
        ),
    }),
    [bridge],
  );
  const [dockTab, setDockTab] = useState<DockTab>("agent");

  const { refresh } = tree;
  useEvent("files.changed", ({ paths, revisions }) => {
    refresh(paths);
    void documents.changed(paths, revisions);
  });

  const open = useCallback((entry: Entry) => {
    setTabs((current) => (current.includes(entry.path) ? current : [...current, entry.path]));
    setActive(entry.path);
  }, []);

  const close = useCallback(
    (path: string) => {
      const index = tabs.indexOf(path);
      const remaining = tabs.filter((candidate) => candidate !== path);
      documents.close(path);
      setTabs(remaining);
      if (path === active) setActive(remaining[Math.min(index, remaining.length - 1)]);
    },
    [tabs, active, documents],
  );

  // Ctrl+W (Cmd+W on a Mac) closes the tab being read, wherever the focus is in this view.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !active) return;
      const key = event.key.toLowerCase();
      if (key === "w") {
        event.preventDefault();
        close(active);
      } else if (key === "s") {
        // Ctrl+S saves the buffer of the tab being read, where the focus is in this view; the host's one path to save.
        event.preventDefault();
        void documents.state(active).document?.save();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, close, documents]);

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

  const doc = file.document;
  const viewer = doc === undefined ? undefined : viewerFor(doc.format);
  const contributions = viewer && doc ? viewer.contributions(doc) : undefined;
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
    // The caret leads the viewer's own items (files-text.html: "Ln 13, Col 38", then the encoding, the language, the line ending).
    end: [
      ...(caret !== undefined && caret.path === active
        ? [{ text: `Ln ${caret.line}, Col ${caret.column}`, title: "Go to line" }]
        : []),
      ...(contributions?.status ?? []),
    ],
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
            <OpenFiles
              paths={tabs}
              active={active}
              dirty={(path) => documents.state(path).document?.dirty === true}
              onSelect={setActive}
              onClose={close}
            />
            <TabPanel prefix={PREFIX} id={active} className="tab-fill" focusable={!viewer?.scrolls}>
              <FileViewer
                key={active}
                path={active}
                document={doc}
                host={host}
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
