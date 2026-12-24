import { formatOf } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import { goImport, takeNewFileAsked, takePendingFile } from "../../route";
import { placeIn, useLooking } from "../../shell/looking";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { Menu, MenuButton, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { togglePanel, useDockDefault } from "../../ui/panels";
import { panelId, TabPanel, type TabSpec, Tabs, tabId } from "../../ui/Tabs";
import type { Caret } from "../../ui/TextEditor";
import { usePublishStatus } from "../../ui/viewStatus";
import { unsavedGuard } from "../../unsaved";
import { viewerFor } from "../../viewers";
import { askRow } from "../../viewers/shared/askRow";
import type { HostApi, LiveContributions, Workspace } from "../../viewers/types";
import { CheckDetails } from "./check/CheckDetails";
import { CheckDialog } from "./check/CheckDialogs";
import { type Asking, CheckPage, useCheckMenu } from "./check/CheckPage";
import { checkedBy, checkTab } from "./check/check-tab";
import { useCheck } from "./check/useCheck";
import { FileAgent, useFileAgent } from "./FileAgent";
import { FileDetails } from "./FileDetails";
import { FileTree } from "./FileTree";
import { FileViewer } from "./FileViewer";
import {
  closeRows,
  extensionOf,
  hostRows,
  type Making,
  placeName,
  placeNamed,
  placeOf,
  plainRows,
  type TabActions,
  type TreeActions,
  tabRows,
  tasksOf,
  treeRows,
  viewerNow,
  viewersOf,
} from "./menus";
import { NameField } from "./NameField";
import { checkName, checkRename, followRename, type NewKind, reasonOf } from "./newEntry";
import { OpenFiles, PREFIX } from "./OpenFiles";
import { useRememberedPlaces } from "./places";
import { AlwaysAsk, DeleteAsk, LeaveAsk } from "./questions";
import { NO_SEARCH, SearchFiles, type SearchState } from "./SearchFiles";
import { baseName, dirName, type Entry } from "./types";
import { filesUnsaved } from "./unsaved";
import { useCloseAsk } from "./useCloseAsk";
import { useFile } from "./useFile";
import type { FilesSession } from "./useFilesSession";
import { useFileTree } from "./useFileTree";

type DockTab = "agent" | "details" | "review";

/** Only the desktop application can hand a file to another program or to the file manager. */
const native = window.workbench as unknown as
  | {
      request(
        method: "shell.openPath" | "shell.showPath",
        params: { path: string },
      ): Promise<boolean>;
    }
  | undefined;

/** Where the person goes from Files: a place of the application, with the file it is about. */
export interface Leaving {
  readonly place: Workspace;
  /** Absent for a new notebook. */
  readonly path?: string;
  /** What to make for the file at `path`, a table, instead of opening it. */
  readonly make?: Making;
}

/** The Files activity: the project tree, the open files, and the dock (files.html, files-text.html, files-media.html). */
export function FilesShell({
  session,
  onLeave,
}: {
  session: FilesSession;
  /** The person said yes: open the file in that place. */
  onLeave(to: Leaving): void;
}) {
  const { t } = useLingui();
  // files.html and its states draw the dock 380 px wide.
  useDockDefault(380);
  const tree = useFileTree();
  const { documents, place: files, tabs, setTabs, active, setActive } = session;
  /** Of these, the ones closing would lose: a file that Analysis has open too keeps its text there. */
  const losing = useCallback(
    (paths: readonly string[]) =>
      documents.dirtyPaths(paths).filter((path) => !documents.openElsewhere(path, files)),
    [documents, files],
  );
  // `undefined`: the person has not chosen, so the Review is shown when there is something to review, else the Details.
  const [chosenDock, setDockTab] = useState<DockTab>();
  const [menu, setMenu] = useState<{
    label: string;
    rows: readonly MenuRow[];
    at: MenuPoint;
    opener: HTMLElement;
  }>();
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
  const [away, setAway] = useState<{ readonly name: string; go(): void }>();
  const remembered = useRememberedPlaces();
  const [always, setAlways] = useState<string>();
  const [search, setSearch] = useState<SearchState>(NO_SEARCH);
  const [searching, setSearching] = useState(false);
  const [goTo, setGoTo] = useState<{ path: string; at: { line: number } }>();
  /** The files whose rule could not be followed, and the person knows. */
  const [rulesSeen, setRulesSeen] = useState<ReadonlySet<string>>(new Set());
  const [treeFailure, setTreeFailure] = useState<string>();
  const agent = useFileAgent();
  /** The revision of the file the delete question is about, read when it opened: the server deletes a file only at the revision seen. */
  const seen = useRef<Promise<string | undefined>>(undefined);
  const bridge = useBridge();
  /** The tab on screen is the check of this manuscript, and not a file. */
  const checked = checkedBy(active);
  const subject = checked ?? active;
  const check = useCheck(checked);
  const [checkAsks, setCheckAsks] = useState<Asking>();
  const [checkSaid, setCheckSaid] = useState("");
  useEffect(() => {
    if (checkSaid === "") return;
    const timer = setTimeout(() => setCheckSaid(""), 4000);
    return () => clearTimeout(timer);
  }, [checkSaid]);
  const checkRows = useCheckMenu(check, setCheckAsks);
  const file = useFile(documents, checked === undefined ? active : undefined);
  const [caret, setCaret] = useState<Caret & { path: string }>();
  useLooking(
    subject === undefined
      ? {}
      : { file: placeIn(subject, caret?.path === active ? caret : undefined) },
  );
  // What the open viewer adds to the side panel, the head, the dock and the status bar (ADR-0060 §4).
  const [live, setLive] = useState<LiveContributions>();
  const activeRef = useRef(active);
  activeRef.current = active;
  const askAgent = agent.ask;
  // The person asked the agent from a menu: its tab is shown, also when the dock is hidden.
  const askAbout = useCallback(
    (path: string, task: string | undefined, selection?: string) => {
      setDockTab("agent");
      togglePanel("dock", false);
      return askAgent(path, task, selection);
    },
    [askAgent],
  );
  /** What a viewer asks of the page around it, as the page is when it asks. */
  const page =
    useRef<Pick<HostApi, "openAt" | "openCheck" | "leaveTo" | "leaveFor" | "search">>(undefined);
  const host = useMemo<HostApi>(
    () => ({
      files: documents,
      showDock: (tab) => {
        setDockTab(tab);
        togglePanel("dock", false);
      },
      openAt: (path, line) => page.current?.openAt(path, line),
      openCheck: (path) => page.current?.openCheck(path),
      leaveTo: (place, path) => page.current?.leaveTo(place, path),
      leaveFor: (place, go) => page.current?.leaveFor(place, go),
      search: (words) => page.current?.search(words),
      ask: (task, selection) =>
        activeRef.current === undefined
          ? Promise.resolve(false)
          : askAbout(activeRef.current, task, selection),
      openInSystem:
        native === undefined
          ? undefined
          : () =>
              activeRef.current !== undefined &&
              void native?.request("shell.openPath", { path: activeRef.current }),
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
    [bridge, documents, askAbout],
  );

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
    if (takeNewFileAsked()) setCreating({ kind: "file", dir: "" });
    // Asked for while Files is the page on screen: the search box, the "For you" list.
    const onFile = () => {
      const path = takePendingFile();
      if (path !== undefined) openPath(path);
    };
    window.addEventListener("kinquiria-file", onFile);
    return () => window.removeEventListener("kinquiria-file", onFile);
  }, [openPath]);

  // The latest tabs, for a close that finishes after a save.
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const dropTab = useCallback(
    (path: string) => {
      const current = tabsRef.current;
      const index = current.indexOf(path);
      const remaining = current.filter((candidate) => candidate !== path);
      if (!documents.openElsewhere(path, files)) documents.close(path);
      // Several tabs can close in one go, before the next drawing.
      tabsRef.current = remaining;
      setTabs(remaining);
      if (path === activeRef.current) {
        const next = remaining[Math.min(index, remaining.length - 1)];
        activeRef.current = next;
        setActive(next);
        // The tab that had the focus is gone with the dialog: the next tab takes it, as a person closing by keyboard expects.
        setTimeout(() => {
          if (next !== undefined && document.activeElement === document.body)
            document.getElementById(tabId(PREFIX, next))?.focus();
        });
      }
    },
    [documents, files, setTabs, setActive],
  );

  // A tab with unsaved text asks before it closes; a clean tab closes at once.
  const closeAsk = useCloseAsk();
  const beginAsk = closeAsk.begin;
  const asking = closeAsk.open;
  const close = useCallback(
    (path: string) => {
      if (asking || unsavedGuard.isLeaving()) return;
      const dirty = losing([path]);
      if (dirty.length === 0) dropTab(path);
      else beginAsk({ documents: filesUnsaved(documents, dirty), proceed: () => dropTab(path) });
    },
    [asking, documents, losing, dropTab, beginAsk],
  );

  // The session reads whether a question about one of these tabs is open.
  useEffect(() => {
    session.asking.current = asking;
    return () => {
      session.asking.current = false;
    };
  }, [session, asking]);

  // Ctrl+W closes the tab being read, Ctrl+S saves it and Ctrl+Shift+F searches, wherever the focus is in this view.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "f" && event.shiftKey) {
        event.preventDefault();
        togglePanel("side", false);
        setSearching(true);
      } else if (event.shiftKey || !active) return;
      else if (key === "w") {
        event.preventDefault();
        close(active);
      } else if (key === "s") {
        event.preventDefault();
        void documents.state(active).document?.save();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, close, documents]);

  /** Closes several tabs with one question about all of them. */
  const closeMany = (paths: readonly string[]) => {
    if (asking || unsavedGuard.isLeaving()) return;
    const drop = () => {
      for (const path of paths) dropTab(path);
    };
    const dirty = losing(paths);
    if (dirty.length === 0) drop();
    else beginAsk({ documents: filesUnsaved(documents, dirty), proceed: drop });
  };

  // The open file is the choice, whenever it changes (a tab, a file opened from elsewhere).
  useEffect(() => {
    if (subject !== undefined) setChosen({ path: subject, dir: false });
  }, [subject]);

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
      // The folder and every folder on the way to it are open, and the new one is chosen and has the focus.
      const parts = checked.path.split("/");
      for (let depth = 1; depth <= parts.length; depth++)
        tree.expand(parts.slice(0, depth).join("/"));
      setChosen({ path: checked.path, dir: true });
      setFocusTo({ path: checked.path });
    }
    return undefined;
  };

  const startRename = (path: string) => {
    setCreating(undefined);
    setRenaming(path);
  };

  const finishRename = (path: string) => {
    setRenaming(undefined);
    setFocusTo({ path });
  };

  const entryOf = (path: string): Entry | undefined =>
    tree.rows.find((row) => row.entry.path === path)?.entry;

  const submitRename =
    (entry: Pick<Entry, "path" | "kind">) =>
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

  /** Writes the rule of the project, and opens the file by it: every other open file of the kind too. */
  const saveRule = async (path: string, chosenViewer: string): Promise<string | undefined> => {
    const ext = extensionOf(path);
    try {
      await bridge.request("project.viewers.set", { glob: `*.${ext}`, viewer: chosenViewer });
    } catch (error) {
      return messageOf(error);
    }
    setAlways(undefined);
    for (const open of tabsRef.current.filter((tab) => extensionOf(tab) === ext))
      openAs(open, chosenViewer);
    setActive(path);
    return undefined;
  };

  const duplicate = (path: string) =>
    bridge.request("files.copy", { path }).then(
      (made) => {
        tree.refresh([made.path]);
        setFocusTo({ path: made.path });
      },
      (failure: unknown) => setTreeFailure(messageOf(failure)),
    );

  /** "Open as": the choice belongs to the tab. Going from a text with unsaved changes to a viewer that does not hold it asks first. */
  const openAs = (path: string, viewer: string) => {
    openPath(path);
    const document = documents.state(path).document;
    const loses =
      document?.dirty === true &&
      viewer !== "text" &&
      document.format === "text" &&
      viewerFor(formatOf(path)).workspace !== undefined;
    if (!loses) return void documents.openAs(path, viewer);
    beginAsk({
      documents: filesUnsaved(documents, [path]),
      proceed: () => void documents.openAs(path, viewer),
    });
  };

  /** Goes to another place of the application, asking first unless the person said not to for that place. */
  const leaveFor = (name: string, go: () => void) =>
    remembered.has(placeNamed(name)) ? go() : setAway({ name, go });
  const leave = (to: Leaving) => leaveFor(placeName(to.place), () => onLeave(to));

  const actions: TreeActions & TabActions = {
    leaveTo: (place, path, make) =>
      // The reader is a tab over the same file: going to it is opening the PDF, and nothing is asked (files-media.js).
      place === "reader"
        ? onLeave({ place, path })
        : leave({ place, path, ...(make === undefined ? {} : { make }) }),
    openInSystem:
      native === undefined ? undefined : (path) => void native?.request("shell.openPath", { path }),
    showInSystem:
      native === undefined ? undefined : (path) => void native?.request("shell.showPath", { path }),
    openAs,
    always: setAlways,
    ask: (path, task) => {
      openPath(path);
      askAbout(path, task);
    },
    copyPath: (path) => void copyText(path),
    viewerOf: (path) => documents.viewerOf(path),
    readOf: (path) => documents.state(path).document?.read,
    newFile: (dir) => startCreate("file", dir),
    newFolder: (dir) => startCreate("folder", dir),
    rename: startRename,
    duplicate: (path) => void duplicate(path),
    remove: (path) => {
      const entry = entryOf(path);
      if (entry !== undefined) startDelete(entry);
    },
    importPdfs: goImport,
    close,
    closeOthers: (path) => closeMany(tabs.filter((other) => other !== path)),
    closeRight: (path) => closeMany(tabs.slice(tabs.indexOf(path) + 1)),
    reveal: (path) => {
      setSearching(false);
      togglePanel("side", false);
      tree.reveal(path);
      setFocusTo({ path });
    },
  };

  const doc = file.document;
  const viewer = doc === undefined ? undefined : viewerFor(doc.format, doc.viewer);
  const described = viewer && doc ? viewer.describe(doc) : undefined;

  page.current = {
    openAt: (path, line) => {
      openPath(path);
      setGoTo({ path, at: { line } });
    },
    openCheck: (path) => openPath(checkTab(path)),
    leaveTo: actions.leaveTo,
    leaveFor,
    search: (words) => {
      togglePanel("side", false);
      setSearch({ ...NO_SEARCH, query: words });
      setSearching(true);
    },
  };

  const review = live?.review;
  const dockTabs: readonly TabSpec<DockTab>[] = [
    { id: "agent", label: t`Agent`, icon: "sparkle" },
    { id: "details", label: t`Details`, icon: "info" },
    ...(review === undefined
      ? []
      : [{ id: "review", label: t`Review`, icon: "comment", count: review.count } as const]),
  ];
  const dockTab =
    chosenDock !== undefined && dockTabs.some((tab) => tab.id === chosenDock)
      ? chosenDock
      : review === undefined
        ? "details"
        : "review";

  // "Ln 13, Col 38 · Plain text": where the caret is, when the text has one, and the kind of file.
  const kind = live?.kind?.text ?? described?.kind;
  const at =
    caret !== undefined && caret.path === active && kind !== undefined
      ? t`Ln ${caret.line}, Col ${caret.column} · ${kind}`
      : kind;
  const kindRows = live?.kind?.rows;
  const status = {
    items: [
      ...(live?.status ?? []),
      ...(checkSaid === "" ? [] : [{ text: checkSaid, title: "", said: true }]),
    ],
    end:
      at === undefined
        ? []
        : [
            {
              text: at,
              title: live?.kind?.title ?? "",
              ...(kindRows ? { menu: { label: t`This file`, rows: kindRows } } : { plain: true }),
            },
          ],
  };
  usePublishStatus(status, JSON.stringify([status, live === undefined]));

  const own = active === undefined || checked !== undefined ? undefined : hostRows(active, actions);
  const moreRows = (): readonly MenuRow[] => {
    if (own === undefined || active === undefined) return [];
    return (
      live?.menu?.rows(own) ??
      plainRows(
        own,
        [],
        askRow(tasksOf(active), (task) => askAbout(active, task)),
      )
    );
  };
  // A script is a text here, which is also run in Analysis (ADR-0073 decision 2).
  const moreName =
    checked === undefined ? (live?.menu?.name ?? t`More for this file`) : t`More for this check`;
  const workspace =
    active === undefined || checked !== undefined
      ? undefined
      : (viewer?.workspace ?? (/\.py$/i.test(active) ? placeOf(active) : undefined));
  const place = workspace === undefined ? "" : placeName(workspace);

  const newRows = (): readonly MenuRow[] => [
    { label: t`New file…`, icon: "file-plus", run: () => startCreate("file") },
    { label: t`New folder…`, icon: "folder-plus", run: () => startCreate("folder") },
    "-",
    {
      label: t`New notebook`,
      icon: "notebook",
      run: () => leave({ place: "analysis" }),
    },
  ];
  const filesRows = (): readonly MenuRow[] => [
    {
      label: t`Search in files…`,
      icon: "search",
      keys: "Ctrl+Shift+F",
      run: () => setSearching(true),
    },
    "-",
    {
      label: t`Only changed files`,
      hint: String(tree.changed),
      checked: tree.onlyChanged,
      run: () => tree.setOnlyChanged(!tree.onlyChanged),
    },
    {
      label: t`Hidden and generated files`,
      checked: tree.extra,
      run: () => tree.setExtra(!tree.extra),
    },
    "-",
    { label: t`Fold all folders`, run: tree.foldAll },
    { label: t`Read the folder again`, icon: "refresh", run: tree.reload },
  ];

  const where = creating === undefined ? "" : creating.dir;
  const backToTree = () => {
    const path = chosen?.path ?? active;
    if (path !== undefined) setFocusTo({ path });
  };
  const failure = tree.error ?? treeFailure;
  const alwaysChoices = always === undefined ? [] : viewersOf(always, actions.readOf(always));
  const canSave = doc?.dirty === true && live?.savesItself !== true;
  return (
    <>
      <aside className="sidepanel" aria-label={t`Files side panel`}>
        <div className="panel-head">
          <h2 className="panel-title">
            <Trans>Files</Trans>
          </h2>
          <MenuButton
            className="btn btn-ghost btn-icon btn-sm"
            name={t`New`}
            title={t`New`}
            label={t`New`}
            rows={newRows}
          >
            <Icon name="plus" />
          </MenuButton>
          <MenuButton
            className="btn btn-ghost btn-icon btn-sm"
            name={t`More for files`}
            title={t`More`}
            label={t`More for files`}
            rows={filesRows}
          >
            <Icon name="more" />
          </MenuButton>
        </div>
        {searching ? (
          <SearchFiles
            state={search}
            onState={setSearch}
            onOpen={(path, line) => page.current?.openAt(path, line)}
            onBack={() => {
              setSearching(false);
              backToTree();
            }}
          />
        ) : (
          <div className="panel-body">
            {failure !== undefined && (
              <p className="notice is-error" role="alert">
                <Icon name="alert" />
                {failure}
              </p>
            )}
            {creating !== undefined && (
              <NameField
                key={`${creating.kind} ${where}`}
                label={
                  creating.kind === "folder"
                    ? where === ""
                      ? t`New folder in the project`
                      : t`New folder in ${where}/`
                    : where === ""
                      ? t`New file in the project`
                      : t`New file in ${where}/`
                }
                value=""
                help={t`Enter to create, Esc to cancel`}
                onSubmit={submitCreate}
                onCancel={() => {
                  setCreating(undefined);
                  backToTree();
                }}
              />
            )}
            {renaming !== undefined && (
              <NameField
                key={renaming}
                label={t`Rename ${baseName(renaming)}`}
                value={baseName(renaming)}
                help={t`Enter to rename, Esc to cancel`}
                onSubmit={submitRename(entryOf(renaming) ?? { path: renaming, kind: "file" })}
                onCancel={() => finishRename(renaming)}
              />
            )}
            {tree.rows.length > 0 ? (
              <FileTree
                rows={tree.rows}
                selected={subject}
                focusTo={focusTo}
                onFocusRow={(entry) => setChosen({ path: entry.path, dir: entry.kind === "dir" })}
                onToggle={toggle}
                onOpen={open}
                onMenu={({ entry, x, y, opener }) =>
                  setMenu({
                    label: entry.path,
                    rows: treeRows({ kind: entry.kind, path: entry.path }, actions),
                    at: { x, y },
                    opener,
                  })
                }
                onRename={(entry) => startRename(entry.path)}
                onDelete={startDelete}
                onCopyPath={(entry) => void copyText(entry.path)}
              />
            ) : (
              tree.ready && (
                <p className="empty">
                  {tree.onlyChanged ? (
                    <Trans>Nothing changed since the last snapshot.</Trans>
                  ) : (
                    <Trans>This project has no files yet.</Trans>
                  )}
                </p>
              )
            )}
          </div>
        )}
        {!searching &&
          live?.sections?.map((section) => (
            <section
              className="fx-outline"
              key={section.id}
              aria-labelledby={`fx-section-${section.id}`}
            >
              <div className="section-label">
                <span id={`fx-section-${section.id}`}>{section.label}</span>
              </div>
              {section.children}
            </section>
          ))}
        {!searching && live?.side}
      </aside>
      <main className="main" aria-label={t`File viewer`}>
        {active === undefined ? (
          <p className="empty">
            <Trans>Open a file from the tree to read it here.</Trans>
          </p>
        ) : (
          <>
            <h1 className="sr-only" id="page-title">
              {checked === undefined ? active : t`Check before submitting`}
            </h1>
            <div className="tabbar fx-head">
              <OpenFiles
                paths={tabs}
                active={active}
                dirty={(path) => documents.state(path).document?.dirty === true}
                onSelect={setActive}
                onClose={close}
                onMenu={({ path, x, y, opener }) =>
                  setMenu({
                    label:
                      checkedBy(path) === undefined ? baseName(path) : t`Check before submitting`,
                    rows: (checkedBy(path) === undefined ? tabRows : closeRows)(
                      path,
                      { alone: tabs.length === 1, last: tabs.at(-1) === path },
                      actions,
                    ),
                    at: { x, y },
                    opener,
                  })
                }
              />
              <div className="tabbar-end">
                {live?.modes && (
                  // biome-ignore lint/a11y/useSemanticElements: the mockup draws the mode switch as a div with role="group"
                  <div className="seg" role="group" aria-label={t`Show as`}>
                    {live.modes.list.map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={mode.id === live.modes?.on}
                        onClick={() => live.modes?.select(mode.id)}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                )}
                {workspace !== undefined && placeOf(active) === workspace && (
                  <button
                    className="btn btn-sm"
                    type="button"
                    onClick={() => actions.leaveTo(workspace, active)}
                  >
                    {workspace === "reader" ? t`Open in the reader` : t`Open in ${place}`}
                  </button>
                )}
                {canSave && (
                  <button
                    className="btn btn-sm"
                    type="button"
                    title={t`Save (Ctrl+S)`}
                    disabled={doc?.saving}
                    onClick={() => void doc?.save()}
                  >
                    <Trans>Save</Trans>
                  </button>
                )}
                {live?.toolbar}
                {check.view?.check !== undefined && (
                  <button
                    className="btn btn-sm"
                    type="button"
                    disabled={check.busy !== undefined}
                    onClick={() => {
                      check.update({ earlier: undefined, picked: undefined });
                      void check.act("submission.check", {});
                    }}
                  >
                    <Icon name="refresh" />
                    <Trans>Check again</Trans>
                  </button>
                )}
                <MenuButton
                  align="start"
                  className="btn btn-sm btn-ghost btn-icon"
                  name={moreName}
                  title={t`More`}
                  label={moreName}
                  rows={checked === undefined ? moreRows : checkRows}
                >
                  <Icon name="more" />
                </MenuButton>
              </div>
            </div>
            <TabPanel prefix={PREFIX} id={active} className="tab-fill" focusable={!viewer?.scrolls}>
              {checked !== undefined ? (
                <CheckPage
                  path={checked}
                  state={check}
                  leaveFor={leaveFor}
                  onAsk={setCheckAsks}
                  onPick={(finding) => {
                    check.update({ picked: finding.id });
                    host.showDock("details");
                  }}
                  onSay={setCheckSaid}
                />
              ) : (
                <FileViewer
                  key={active}
                  document={doc}
                  viewer={viewer}
                  host={host}
                  error={file.error}
                  goTo={goTo?.path === active ? goTo.at : undefined}
                  ruleSeen={rulesSeen.has(active)}
                  onRule={() => setAlways(active)}
                  onRuleSeen={() => setRulesSeen(new Set([...rulesSeen, active]))}
                />
              )}
            </TabPanel>
          </>
        )}
      </main>
      <aside className="dock" aria-label={t`Dock`}>
        <Tabs<DockTab>
          prefix="dock"
          label={t`Dock panels`}
          tabs={dockTabs}
          selected={dockTab}
          onSelect={setDockTab}
        />
        <div
          className="dock-body"
          role="tabpanel"
          id={panelId("dock", dockTab)}
          aria-labelledby={tabId("dock", dockTab)}
        >
          {dockTab === "agent" ? (
            <FileAgent
              path={subject}
              whole={checked === undefined ? undefined : t`Check of ${baseName(checked)}`}
              line={
                doc?.read?.format === "latex" && caret?.path === active ? caret?.line : undefined
              }
              agent={agent}
            />
          ) : checked !== undefined ? (
            <CheckDetails
              state={check}
              onAsk={setCheckAsks}
              openAt={(path, line) => page.current?.openAt(path, line)}
              leaveFor={leaveFor}
            />
          ) : dockTab === "details" ? (
            <FileDetails document={doc} viewer={viewer} live={live} />
          ) : (
            <div className="dock-scroll">{review?.panel}</div>
          )}
        </div>
      </aside>
      {closeAsk.dialog}
      {checked !== undefined && checkAsks !== undefined && (
        <CheckDialog asking={checkAsks} state={check} onAsk={setCheckAsks} />
      )}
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
      {away && (
        <LeaveAsk
          name={away.name}
          onCancel={() => setAway(undefined)}
          onLeave={(remember) => {
            const place = placeNamed(away.name);
            if (remember && place !== undefined) remembered.add(place);
            setAway(undefined);
            away.go();
          }}
        />
      )}
      {always !== undefined && (
        <AlwaysAsk
          path={always}
          choices={alwaysChoices}
          now={viewerNow(always, actions)}
          onCancel={() => setAlways(undefined)}
          onSave={(chosenViewer) => saveRule(always, chosenViewer)}
        />
      )}
      {menu && (
        <Menu
          label={menu.label}
          rows={menu.rows}
          at={menu.at}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus) menu.opener.focus();
          }}
        />
      )}
    </>
  );
}
