import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import { goImport, takePendingFile } from "../../route";
import { ContextMenu } from "../../ui/ContextMenu";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { useDockDefault } from "../../ui/panels";
import { panelId, TabPanel, type TabSpec, Tabs, tabId } from "../../ui/Tabs";
import { Unavailable } from "../../ui/Unavailable";
import { usePublishStatus } from "../../ui/viewStatus";
import { unsavedGuard } from "../../unsaved";
import { viewerFor } from "../../viewers";
import type { HostApi, LiveContributions } from "../../viewers/types";
import { DeleteAsk } from "./DeleteAsk";
import { DockAgent } from "./DockAgent";
import { FileTree, type MenuRequest, TreeLegend } from "./FileTree";
import { FileViewer } from "./FileViewer";
import { checkName, type NewKind, reasonOf } from "./newEntry";
import { OpenFiles, PREFIX } from "./OpenFiles";
import { checkRename, followRename, treeMenu } from "./treeMenu";
import { baseName, dirName, type Entry } from "./types";
import { filesUnsaved } from "./unsaved";
import { useCloseAsk } from "./useCloseAsk";
import { useFile } from "./useFile";
import type { FilesSession } from "./useFilesSession";
import { useFileTree } from "./useFileTree";

type DockTab = string;
const AGENT_TAB: TabSpec<DockTab> = { id: "agent", label: "Agent", icon: "sparkle" };
const DOCK_TABS: readonly TabSpec<DockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

/** The Files activity: the project tree, the open files, and the dock (files.html). */
export function FilesShell({
  projectName,
  session,
}: {
  projectName: string | undefined;
  session: FilesSession;
}) {
  // files.html and its states draw the dock 380 px wide.
  useDockDefault(380);
  const tree = useFileTree();
  const { documents, tabs, setTabs, active, setActive } = session;
  const [menu, setMenu] = useState<MenuRequest>();
  // What the person last chose in the tree: the file open, or a folder; New file and New folder start from it.
  const [chosen, setChosen] = useState<{ path: string; dir: boolean }>();
  const [creating, setCreating] = useState<{ kind: NewKind; dir: string }>();
  const [renaming, setRenaming] = useState<string>();
  const [focusTo, setFocusTo] = useState<{ path: string }>();
  const [deleting, setDeleting] = useState<{
    entry: Entry;
    unsaved: boolean;
    refusal?: string;
    busy: boolean;
  }>();
  /** The revision of the file the delete question is about, read when it opened: the server deletes a file only at the revision seen. */
  const seen = useRef<Promise<string | undefined>>(undefined);
  const bridge = useBridge();
  const file = useFile(documents, active);
  const [caret, setCaret] = useState<{ path: string; line: number; column: number }>();
  // What the open viewer adds to the side panel, the head, the dock and the status bar (ADR-0060 §4).
  const [live, setLive] = useState<LiveContributions>();
  const activeRef = useRef(active);
  activeRef.current = active;
  const host = useMemo<HostApi>(
    () => ({
      request: (m, p) => bridge.request(m, p),
      contribute: (contributions) => {
        setLive(contributions);
        return () => setLive((current) => (current === contributions ? undefined : current));
      },
      publishSelection: (selection) =>
        setCaret(
          selection === undefined || activeRef.current === undefined
            ? undefined
            : { path: activeRef.current, ...selection },
        ),
    }),
    [bridge],
  );
  // `undefined`: the person has not chosen, so the viewer's own first tab (or the Agent) is shown.
  const [chosenDock, setDockTab] = useState<DockTab>();

  const { refresh } = tree;
  useEvent("files.changed", ({ paths }) => refresh(paths));

  const openPath = useCallback(
    (path: string) => {
      setTabs((current) => (current.includes(path) ? current : [...current, path]));
      setActive(path);
    },
    [setTabs, setActive],
  );
  const open = useCallback((entry: Entry) => openPath(entry.path), [openPath]);

  // A file another view asked Files to open (the Manuscripts entry opens the main manuscript).
  useEffect(() => {
    const pending = takePendingFile();
    if (pending !== undefined) openPath(pending);
  }, [openPath]);

  // The latest tabs, for a close that finishes after a save.
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const dropTab = useCallback(
    (path: string) => {
      const current = tabsRef.current;
      const index = current.indexOf(path);
      const remaining = current.filter((candidate) => candidate !== path);
      documents.close(path);
      setTabs(remaining);
      if (path === activeRef.current) {
        const next = remaining[Math.min(index, remaining.length - 1)];
        setActive(next);
        // The tab that had the focus is gone with the dialog: the next tab takes it, as a person closing by keyboard expects.
        setTimeout(() => {
          if (next !== undefined && document.activeElement === document.body)
            document.getElementById(tabId(PREFIX, next))?.focus();
        });
      }
    },
    [documents, setTabs, setActive],
  );

  // A tab with unsaved text asks before it closes (files-close-unsaved.html); a clean tab closes at once.
  const closeAsk = useCloseAsk();
  const beginAsk = closeAsk.begin;
  const asking = closeAsk.open;
  const close = useCallback(
    (path: string) => {
      if (asking || unsavedGuard.isLeaving()) return;
      const dirty = documents.dirtyPaths([path]);
      if (dirty.length === 0) dropTab(path);
      else beginAsk({ documents: filesUnsaved(documents, dirty), proceed: () => dropTab(path) });
    },
    [asking, documents, dropTab, beginAsk],
  );

  // The session reads whether a question about one of these tabs is open.
  useEffect(() => {
    session.asking.current = asking;
    return () => {
      session.asking.current = false;
    };
  }, [session, asking]);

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

  // The open file is the choice, whenever it changes (a tab, a file opened from elsewhere).
  useEffect(() => {
    if (active !== undefined) setChosen({ path: active, dir: false });
  }, [active]);

  /** The folder a new entry goes in: the chosen folder, the folder of the chosen file, or the root. */
  const targetDir = (): string =>
    chosen === undefined ? "" : chosen.dir ? chosen.path : dirName(chosen.path);

  const startCreate = (kind: NewKind, dir = targetDir()) => {
    if (dir !== "" && !tree.rows.some((row) => row.entry.path === dir && row.expanded))
      tree.expand(dir);
    setCreating({ kind, dir });
  };

  const submitCreate = async (name: string): Promise<string | undefined> => {
    if (creating === undefined) return undefined;
    const { kind, dir } = creating;
    const checked = checkName(name, kind, dir);
    if ("error" in checked) return checked.error;
    try {
      if (kind === "file") await bridge.request("files.create", { path: checked.path });
      else await bridge.request("files.mkdir", { path: checked.path });
    } catch (failure) {
      return reasonOf(messageOf(failure), name.trim().replace(/\/+$/, ""), dir);
    }
    setCreating(undefined);
    if (kind === "file") openPath(checked.path);
    else {
      // The folder and every folder on the way to it are open, and the new one is chosen.
      const parts = checked.path.split("/");
      for (let depth = 1; depth <= parts.length; depth++)
        tree.expand(parts.slice(0, depth).join("/"));
      setChosen({ path: checked.path, dir: true });
    }
    return undefined;
  };

  const startRename = (entry: Entry) => {
    setMenu(undefined);
    setCreating(undefined);
    setRenaming(entry.path);
  };

  const finishRename = (path: string) => {
    setRenaming(undefined);
    setFocusTo({ path });
  };

  const submitRename =
    (entry: Entry) =>
    async (name: string): Promise<string | undefined> => {
      const checked = checkRename(name, entry);
      if ("error" in checked) return checked.error;
      if ("unchanged" in checked) {
        finishRename(entry.path);
        return undefined;
      }
      try {
        await bridge.request("files.rename", { from: entry.path, to: checked.path });
      } catch (failure) {
        return reasonOf(messageOf(failure), name.trim(), dirName(entry.path));
      }
      // The buffers, the tabs and the tree take the new path; the server's announcement of the old one then finds nothing open.
      documents.moved(entry.path, checked.path);
      const next = followRename(tabsRef.current, activeRef.current, entry.path, checked.path);
      setTabs(next.tabs);
      setActive(next.active);
      tree.rename(entry.path, checked.path);
      setChosen({ path: checked.path, dir: entry.kind === "dir" });
      finishRename(checked.path);
      return undefined;
    };

  const startDelete = (entry: Entry) => {
    setMenu(undefined);
    setCreating(undefined);
    setRenaming(undefined);
    seen.current =
      entry.kind === "dir"
        ? Promise.resolve(undefined)
        : bridge.request("files.read2", { path: entry.path, maxBytes: 1 }).then(
            (read) => read.revision,
            () => undefined,
          );
    setDeleting({ entry, unsaved: documents.dirtyPaths([entry.path]).length > 0, busy: false });
  };

  const confirmDelete = async () => {
    if (deleting === undefined) return;
    const { entry } = deleting;
    setDeleting({ ...deleting, busy: true });
    try {
      const revision = await seen.current;
      await bridge.request("files.delete", {
        path: entry.path,
        ...(revision === undefined ? {} : { revision }),
      });
    } catch (failure) {
      const message = messageOf(failure);
      const sentence = message.charAt(0).toUpperCase() + message.slice(1);
      setDeleting({
        ...deleting,
        busy: false,
        refusal: /[.!?]$/.test(sentence) ? sentence : `${sentence}.`,
      });
      return;
    }
    const index = tree.rows.findIndex((row) => row.entry.path === entry.path);
    const neighbour = tree.rows[index + 1] ?? tree.rows[index - 1];
    if (tabsRef.current.includes(entry.path)) dropTab(entry.path);
    setDeleting(undefined);
    setChosen(undefined);
    if (neighbour !== undefined) setFocusTo({ path: neighbour.entry.path });
  };

  const toggle = (entry: Entry) => {
    setChosen({ path: entry.path, dir: true });
    toggleRow(entry);
  };
  const toggleRow = (entry: Entry) =>
    tree.rows.find((row) => row.entry.path === entry.path)?.expanded
      ? tree.collapse(entry.path)
      : tree.expand(entry.path);

  const doc = file.document;
  // Dock tabs: the viewer's own (Build, Proposals, Comments), then the Agent; without a viewer's, Agent, Review and Claim.
  const dockTabs: readonly TabSpec<DockTab>[] =
    live?.dock === undefined ? DOCK_TABS : [...live.dock.tabs, AGENT_TAB];
  const dockTab =
    chosenDock !== undefined && dockTabs.some((tab) => tab.id === chosenDock)
      ? chosenDock
      : (live?.dock?.initial ?? "agent");
  const viewer = doc === undefined ? undefined : viewerFor(doc.format, doc.read.viewer);
  const contributions = viewer && doc ? viewer.contributions(doc) : undefined;
  const changed = tree.changes.modified + tree.changes.new;
  const status = {
    items: [
      ...(tree.vcs === "git"
        ? [
            {
              icon: "diff" as const,
              text: `${changed} changed`,
              title: `Files changed since the last snapshot: ${tree.changes.modified} modified, ${tree.changes.new} new`,
            },
          ]
        : []),
      ...(live?.status ?? []),
    ],
    // The caret leads the viewer's own items (files-text.html: "Ln 13, Col 38", then the encoding, the language, the line ending).
    end: [
      ...(caret !== undefined && caret.path === active
        ? [{ text: `Ln ${caret.line}, Col ${caret.column}`, title: "Go to line" }]
        : []),
      ...(contributions?.status ?? []),
    ],
  };

  usePublishStatus(status, JSON.stringify(status));
  const menuRows =
    menu === undefined
      ? undefined
      : treeMenu(
          { kind: menu.entry.kind, path: menu.entry.path, name: menu.entry.name },
          {
            open: () => (menu.entry.kind === "dir" ? toggle(menu.entry) : open(menu.entry)),
            copyPath: () => void copyText(menu.entry.path),
            newFile: () =>
              startCreate(
                "file",
                menu.entry.kind === "dir" ? menu.entry.path : dirName(menu.entry.path),
              ),
            newFolder: () =>
              startCreate(
                "folder",
                menu.entry.kind === "dir" ? menu.entry.path : dirName(menu.entry.path),
              ),
            rename: () => startRename(menu.entry),
            remove: () => startDelete(menu.entry),
            importPdfs: () => goImport(menu.entry.path),
          },
        );
  return (
    <>
      <aside className="sidepanel" aria-label="Files side panel">
        <div className="panel-head">
          <h2 className="panel-title">Files</h2>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="New file"
            title="New file"
            onClick={() => startCreate("file")}
          >
            <Icon name="file-plus" />
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="New folder"
            title="New folder"
            onClick={() => startCreate("folder")}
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
            {tree.rows.length > 0 || creating !== undefined ? (
              <FileTree
                rows={tree.rows}
                selected={chosen?.path ?? active}
                creating={
                  creating && {
                    ...creating,
                    submit: submitCreate,
                    cancel: () => setCreating(undefined),
                  }
                }
                renaming={
                  renaming === undefined
                    ? undefined
                    : {
                        path: renaming,
                        submit: submitRename(
                          tree.rows.find((row) => row.entry.path === renaming)?.entry as Entry,
                        ),
                        cancel: () => finishRename(renaming),
                      }
                }
                focusTo={focusTo}
                onToggle={toggle}
                onOpen={open}
                onMenu={setMenu}
                onRename={startRename}
                onDelete={startDelete}
                onCopyPath={(entry) => void copyText(entry.path)}
              />
            ) : (
              tree.ready && <p className="empty">This project has no files yet.</p>
            )}
          </div>
          {live?.sections?.map((section) => (
            <div className="panel-section" key={section.id}>
              <div className="section-label">{section.label}</div>
              {section.children}
            </div>
          ))}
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
                toolbar={live?.toolbar}
                searchHidden={live?.hideSearch}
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
          tabs={dockTabs}
          selected={dockTab}
          onSelect={setDockTab}
        />
        {dockTab === "agent" ? (
          <DockAgent
            file={active === undefined ? undefined : baseName(active)}
            idle={live?.dock !== undefined}
          />
        ) : (
          <div
            className="dock-body"
            role="tabpanel"
            id={panelId("dock", dockTab)}
            aria-labelledby={tabId("dock", dockTab)}
          >
            {live?.dock?.tabs.find((tab) => tab.id === dockTab)?.panel ?? (
              <Unavailable title={dockTab === "review" ? "Review" : "Claim"}>
                {dockTab === "review"
                  ? "Comments and threads on a file have no review sidecar server method."
                  : "Claim bindings have no server method."}
              </Unavailable>
            )}
          </div>
        )}
      </aside>
      {closeAsk.dialog}
      {deleting && (
        <DeleteAsk
          name={deleting.entry.name}
          dir={deleting.entry.kind === "dir"}
          unsaved={deleting.unsaved}
          refusal={deleting.refusal}
          busy={deleting.busy}
          onCancel={() => setDeleting(undefined)}
          onConfirm={() => void confirmDelete()}
        />
      )}
      {menu && menuRows && (
        <ContextMenu
          label={menuRows.label}
          x={menu.x}
          y={menu.y}
          items={menuRows.items}
          onClose={closeMenu}
        />
      )}
    </>
  );
}
