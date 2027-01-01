import {
  FIGURE_FOLDER,
  FIGURE_SUFFIX,
  formatOf,
  newFigure,
  serializeFigure,
} from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import { openPage } from "../../bridge/native";
import { languageOf } from "../../languages";
import { goImport, takeNewFileAsked, takePendingFile } from "../../route";
import { placeIn, useLooking } from "../../shell/looking";
import { copyText } from "../../ui/clipboard";
import { Empty } from "../../ui/Empty";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { Menu, MenuButton, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { runThere } from "../../ui/menu-commands";
import { tipNow } from "../../ui/own-keys";
import { togglePanel, useDockDefault } from "../../ui/panels";
import { panelId, type TabSpec, Tabs, tabId } from "../../ui/Tabs";
import type { Caret } from "../../ui/TextEditor";
import { usePublishStatus } from "../../ui/viewStatus";
import { unsavedGuard } from "../../unsaved";
import { viewerFor } from "../../viewers";
import type {
  CellPlace,
  GoTo,
  HostApi,
  LiveContributions,
  Naming,
  Workspace,
} from "../../viewers/types";
import { useProjectBatchHelp } from "../analysis/far/useBatchHelp";
import { CheckDetails } from "./check/CheckDetails";
import { CheckDialog } from "./check/CheckDialogs";
import type { Asking } from "./check/CheckPage";
import { useChecks } from "./check/useCheck";
import { FileAgent, useFileAgent } from "./FileAgent";
import { FileDetails } from "./FileDetails";
import { type Compared, FileGroup, tabsPrefix, useOpenFile } from "./FileGroup";
import { FileTree, type TreeNaming } from "./FileTree";
import { FileVersions, useHasVersions } from "./FileVersions";
import {
  aside,
  besides,
  closed,
  type GroupId,
  goTo as goToGroup,
  groupOf,
  opened,
  otherGroup,
  renamed,
} from "./file-groups";
import { Groups } from "./Groups";
import { KeptAsk } from "./KeptAsk";
import { MANUSCRIPT_NAME, manuscriptText } from "./manuscriptTemplates";
import {
  extensionOf,
  type Making,
  placeName,
  placeNamed,
  severalRows,
  type TabActions,
  type TreeActions,
  treeRows,
  viewerNow,
  viewersOf,
} from "./menus";
import { isIn, outermost } from "./moving";
import { NameField } from "./NameField";
import { checkName, checkRename, type NewKind, reasonOf } from "./newEntry";
import { tabName } from "./OpenFiles";
import { checkedBy, checkTab, fileOf, isFileTab, versionIn, versionTab } from "./page-tab";
import { useRememberedPlaces } from "./places";
import { AlwaysAsk, DeleteAsk, LeaveAsk } from "./questions";
import { NO_SEARCH, SearchFiles, type SearchState } from "./SearchFiles";
import { baseName, dirName, type Entry } from "./types";
import { filesUnsaved } from "./unsaved";
import { useCloseAsk } from "./useCloseAsk";
import type { FilesSession } from "./useFilesSession";
import { type Row, useFileTree } from "./useFileTree";
import { useSeveral } from "./useSeveral";
import { useTabKeys } from "./useTabKeys";
import { VersionDetails } from "./version/VersionPage";

type DockTab = "agent" | "details" | "review" | "notes" | "versions" | "work";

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
  /** The cell of the notebook at `path` that is shown. */
  readonly cell?: CellPlace;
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
  const { documents, place: files, layout, now, change } = session;
  const { current } = layout;
  // The panels, the status bar and the keys are about the file of the group the person is in.
  const { tabs, active } = groupOf(layout);
  /** The file is open in the other group, or in Analysis: closing it in this one loses nothing. */
  const keptOpen = useCallback(
    (path: string, group: GroupId) =>
      otherGroup(now(), group)?.tabs.includes(path) === true ||
      documents.openElsewhere(path, files),
    [documents, files, now],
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
  /** A name the open viewer asks for (the label of a manuscript). */
  const [naming, setNaming] = useState<Naming>();
  const [focusTo, setFocusTo] = useState<{ path: string }>();
  const [deletingKept, setDeletingKept] = useState<string>();
  const [deleting, setDeleting] = useState<{
    entry: Entry;
    /** The others selected with it. */
    others: readonly Entry[];
    unsaved: boolean;
  }>();
  const [away, setAway] = useState<{ readonly name: string; go(): void }>();
  const remembered = useRememberedPlaces();
  const [always, setAlways] = useState<string>();
  const [search, setSearch] = useState<SearchState>(NO_SEARCH);
  const [searching, setSearching] = useState(false);
  const [goTo, setGoTo] = useState<{ path: string; at: GoTo; group: GroupId }>();
  const [treeFailure, setTreeFailure] = useState<string>();
  const agent = useFileAgent();
  /** The revision of the file the delete question is about, read when it opened: the server deletes a file only at the revision seen. */
  const seen = useRef(new Map<string, Promise<string | undefined>>());
  const bridge = useBridge();
  /** The tab on screen is the check of this manuscript, and not a file. */
  const checked = checkedBy(active);
  const version = versionIn(active);
  const subject = active === undefined ? undefined : fileOf(active);
  const checkOf = useChecks(layout.groups.flatMap((group) => checkedBy(group.active) ?? []));
  const check = checked === undefined ? undefined : checkOf(checked);
  const [checkAsks, setCheckAsks] = useState<{ readonly path: string; readonly asking: Asking }>();
  const askCheck = (path: string, asking: Asking | undefined) =>
    setCheckAsks(asking === undefined ? undefined : { path, asking });
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (said === "") return;
    const timer = setTimeout(() => setSaid(""), 4000);
    return () => clearTimeout(timer);
  }, [said]);
  const {
    document: doc,
    viewer,
    described,
  } = useOpenFile(documents, active !== undefined && isFileTab(active) ? active : undefined);
  const [carets, setCarets] = useState<Partial<Record<GroupId, Caret & { path: string }>>>({});
  const caret = carets[current]?.path === active ? carets[current] : undefined;
  const [cells, setCells] = useState<Partial<Record<GroupId, string>>>({});
  const chosenCells = cells[current];
  useLooking(
    subject === undefined
      ? {}
      : {
          file:
            chosenCells === undefined
              ? placeIn(subject, caret)
              : { path: subject, cells: chosenCells },
        },
  );
  // What the open viewer adds to the side panel, the head, the dock and the status bar (ADR-0060 §4).
  const [lives, setLives] = useState<Partial<Record<GroupId, LiveContributions>>>({});
  const live = lives[current];
  const [compared, setCompared] = useState<Partial<Record<GroupId, Compared>>>({});
  const { ask: askAgent, inSession } = agent;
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
    useRef<
      Pick<
        HostApi,
        | "openAt"
        | "insertInto"
        | "openCheck"
        | "openVersion"
        | "leaveTo"
        | "leaveFor"
        | "search"
        | "name"
        | "openAsText"
      >
    >(undefined);
  const hosts = useMemo(() => {
    const hostOf = (id: GroupId): HostApi => {
      const path = () => groupOf(now(), id).active;
      return {
        files: documents,
        isCurrent: () => now().current === id,
        showDock: (tab) => {
          setDockTab(tab);
          togglePanel("dock", false);
        },
        openAt: (path, line) => page.current?.openAt(path, line),
        insertInto: (path, what) => page.current?.insertInto(path, what),
        openCheck: (path) => page.current?.openCheck(path),
        openVersion: (version, beside) => page.current?.openVersion(version, beside),
        leaveTo: (place, path, make, cell) => page.current?.leaveTo(place, path, make, cell),
        leaveFor: (place, go) => page.current?.leaveFor(place, go),
        search: (words) => page.current?.search(words),
        name: (asked) => page.current?.name(asked),
        ask: (task, selection) => {
          const about = path();
          return about === undefined ? Promise.resolve(false) : askAbout(about, task, selection);
        },
        askWith: async (send) => {
          const about = path();
          if (about === undefined) return;
          await inSession(about, send);
          setDockTab("agent");
          togglePanel("dock", false);
        },
        openAsText: () => page.current?.openAsText(),
        openPage: (url) => openPage(bridge, url),
        openInSystem:
          native === undefined
            ? undefined
            : () => {
                const open = path();
                if (open !== undefined) void native?.request("shell.openPath", { path: open });
              },
        request: (m, p) => bridge.request(m, p),
        contribute: (contributions) => {
          setLives((all) => ({ ...all, [id]: contributions }));
          return () =>
            setLives((all) => (all[id] === contributions ? { ...all, [id]: undefined } : all));
        },
        publishCells: (cells) => setCells((all) => ({ ...all, [id]: cells })),
        publishSelection: (selection) => {
          const open = path();
          const at = selection && open !== undefined ? { path: open, ...selection } : undefined;
          setCarets((all) => ({ ...all, [id]: at }));
        },
      };
    };
    return { one: hostOf("one"), two: hostOf("two") };
  }, [bridge, documents, askAbout, inSession, now]);

  // A batch script of the project is written with what its cluster is known to have.
  const batch = useProjectBatchHelp(
    layout.groups.some(({ active: on }) => on !== undefined && languageOf(on).id === "shell"),
  );
  const helped = useMemo(
    () => ({ one: { ...hosts.one, help: batch }, two: { ...hosts.two, help: batch } }),
    [hosts, batch],
  );

  const { refresh } = tree;
  useEvent("files.changed", ({ paths }) => refresh(paths));

  const openPath = useCallback((path: string) => change((all) => opened(all, path)), [change]);
  /** Shows a file on the other side. `down`: chosen from its tab, so the keyboard goes there too. */
  const openAside = useCallback(
    (path: string, down?: boolean) => {
      change((all) => aside(all, path, down));
      const { id } = groupOf(now());
      if (down !== undefined)
        setTimeout(() => document.getElementById(tabId(tabsPrefix(id), path))?.focus());
    },
    [change, now],
  );
  const open = useCallback((entry: Entry) => openPath(entry.path), [openPath]);

  // A file another view asked Files to open (the Manuscripts entry opens the main manuscript); the tree shows where it is.
  const { reveal } = tree;
  useEffect(() => {
    const onFile = () => {
      const file = takePendingFile();
      if (file === undefined) return;
      reveal(file.path);
      if (file.insert === undefined) openPath(file.path);
      else page.current?.insertInto(file.path, file.insert);
    };
    onFile();
    if (takeNewFileAsked()) setCreating({ kind: "file", dir: "" });
    // Asked for while Files is the page on screen: the search box, the "For you" list.
    window.addEventListener("kinquiria-file", onFile);
    return () => window.removeEventListener("kinquiria-file", onFile);
  }, [openPath, reveal]);

  const dropTab = useCallback(
    (path: string, group: GroupId) => {
      const wasOpen = groupOf(now(), group).active === path;
      if (!keptOpen(path, group)) documents.close(path);
      change((all) => closed(all, group, path));
      if (!wasOpen) return;
      // The tab that had the focus is gone with the dialog: the next tab takes it, as a person closing by keyboard expects.
      const { id, active: next } = groupOf(now());
      setTimeout(() => {
        if (next !== undefined && document.activeElement === document.body)
          document.getElementById(tabId(tabsPrefix(id), next))?.focus();
      });
    },
    [documents, keptOpen, change, now],
  );

  // A tab with unsaved text asks before it closes; a clean tab closes at once.
  const closeAsk = useCloseAsk();
  const beginAsk = closeAsk.begin;
  const asking = closeAsk.open;
  /** Closes these tabs of a group, with one question about all of them. */
  const closeTabs = useCallback(
    (paths: readonly string[], group: GroupId) => {
      if (asking || unsavedGuard.isLeaving()) return;
      const drop = () => {
        for (const path of paths) {
          dropTab(path, group);
          session.history.closed(path);
        }
      };
      const losing = documents.dirtyPaths(paths).filter((path) => !keptOpen(path, group));
      if (losing.length === 0) drop();
      else beginAsk({ documents: filesUnsaved(documents, losing), proceed: drop });
    },
    [asking, documents, keptOpen, dropTab, beginAsk, session],
  );

  // The session reads whether a question about one of these tabs is open.
  useEffect(() => {
    session.asking.current = asking;
    return () => {
      session.asking.current = false;
    };
  }, [session, asking]);

  // Ctrl+W closes the tab being read, Ctrl+S saves it, and Ctrl+\ shows it on both sides, wherever the focus is
  // in this view.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (event.shiftKey || !active) return;
      if (key === "w") {
        event.preventDefault();
        closeTabs([active], current);
      } else if (key === "\\") {
        event.preventDefault();
        openAside(active, false);
      } else if (key === "s") {
        event.preventDefault();
        void documents.state(active).document?.save();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, current, closeTabs, openAside, documents]);

  // The open file is the choice, whenever it changes (a tab, a file opened from elsewhere).
  useEffect(() => {
    if (subject !== undefined) setChosen({ path: subject, dir: false });
  }, [subject]);

  /** The folder a new entry goes in: the chosen folder, the folder of the chosen file, or the root. */
  const targetDir = (): string =>
    chosen === undefined ? "" : chosen.dir ? chosen.path : dirName(chosen.path);

  const startCreate = (kind: NewKind, dir = targetDir()) => {
    // The folder and those it is in are opened: the name is typed among what they hold.
    if (dir !== "") tree.reveal(`${dir}/.`);
    setNaming(undefined);
    setRenaming(undefined);
    setCreating({ kind, dir });
  };

  useTabKeys(session, {
    prefixOf: tabsPrefix,
    openPath,
    newFile: () => {
      togglePanel("side", false);
      setSearching(false);
      startCreate("file");
    },
  });

  const submitCreate = async (name: string): Promise<string | undefined> => {
    if (creating === undefined) return undefined;
    const { kind, dir } = creating;
    const checked = checkName(name, kind, dir);
    if ("error" in checked) return checked.error;
    try {
      if (kind === "folder") await bridge.request("files.mkdir", { path: checked.path });
      else
        await bridge.request("files.create", {
          path: checked.path,
          ...(kind === "file"
            ? {}
            : {
                text: kind === "figure" ? serializeFigure(newFigure()) : manuscriptText(kind),
              }),
        });
    } catch (failure) {
      return reasonOf(messageOf(failure), name.trim().replace(/\/+$/, ""), dir);
    }
    setCreating(undefined);
    if (kind !== "folder") openPath(checked.path);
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
    setNaming(undefined);
    // Its row is where the name is typed: it may be in a folder that is closed, or left out of what is shown.
    if (entryOf(path) === undefined) {
      tree.setOnlyChanged(false);
      tree.reveal(path);
    }
    setRenaming(path);
  };

  const finishRename = (path: string) => {
    setRenaming(undefined);
    setFocusTo({ path });
  };

  const entryOf = (path: string): Entry | undefined =>
    tree.rows.find((row) => row.entry.path === path)?.entry;

  /** The file or folder is there now: the buffers, the tabs and the tree take the new path, and the server's word about the old one finds nothing open. */
  const movePath = async (from: string, to: string) => {
    await bridge.request("files.rename", { from, to });
    documents.moved(from, to);
    change((all) => renamed(all, from, to));
    session.history.moved(from, to);
    tree.rename(from, to);
  };
  const { several, drag, withIt, copy, paste, ...did } = useSeveral({
    rows: tree.rows,
    moveOne: ({ from, to }) => movePath(from, to),
    expand: tree.expand,
    onMade: (paths) => {
      for (const path of paths) tree.reveal(path);
      tree.refresh(paths);
      const last = paths.at(-1);
      if (last !== undefined) setFocusTo({ path: last });
    },
    say: setSaid,
    onFailure: setTreeFailure,
  });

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
        await movePath(entry.path, checked.path);
      } catch (failure) {
        return reasonOf(messageOf(failure), name.trim(), dirName(entry.path));
      }
      did.renamed({ from: entry.path, to: checked.path });
      setChosen({ path: checked.path, dir: entry.kind === "dir" });
      finishRename(checked.path);
      return undefined;
    };

  const startDelete = (entry: Entry) => {
    setCreating(undefined);
    setRenaming(undefined);
    const paths = outermost(withIt(entry.path));
    const all = paths.flatMap((path) => entryOf(path) ?? []);
    seen.current = new Map(
      all.map(({ path, kind }) => [
        path,
        kind === "dir"
          ? Promise.resolve(undefined)
          : bridge.request("files.read2", { path, maxBytes: 1 }).then(
              (read) => read.revision,
              () => undefined,
            ),
      ]),
    );
    const [first = entry, ...others] = all;
    const open = documents.openPaths().filter((path) => paths.some((one) => isIn(one, path)));
    setDeleting({ entry: first, others, unsaved: documents.dirtyPaths(open).length > 0 });
  };

  const confirmDelete = async (how: { readonly forGood?: true }) => {
    if (deleting === undefined) return;
    let left = [deleting.entry, ...deleting.others];
    const index = tree.rows.findIndex((row) => row.entry.path === left.at(-1)?.path);
    const kept = (row: Row | undefined) =>
      row !== undefined && !left.some(({ path }) => path === row.entry.path) ? row : undefined;
    const neighbour = kept(tree.rows[index + 1]) ?? kept(tree.rows[index - left.length]);
    for (let next = left[0]; next !== undefined; next = left[0]) {
      const { path } = next;
      const revision = await seen.current.get(path);
      await bridge
        .request("files.delete", { path, ...(revision === undefined ? {} : { revision }), ...how })
        .catch((failure: unknown) => {
          // What was deleted before this one is no longer asked about.
          setDeleting({ ...deleting, entry: left[0] ?? deleting.entry, others: left.slice(1) });
          throw failure;
        });
      for (const { id, tabs } of now().groups)
        for (const tab of tabs) if (isIn(path, tab)) dropTab(tab, id);
      session.history.gone(path);
      left = left.slice(1);
    }
    setDeleting(undefined);
    setChosen(undefined);
    if (neighbour !== undefined) setFocusTo({ path: neighbour.entry.path });
  };

  /** The name that is typed in the tree: of a new entry, or of one that is there. */
  const newLabel = (kind: NewKind, dir: string): string => {
    if (kind === "folder")
      return dir === "" ? t`New folder in the project` : t`New folder in ${dir}/`;
    if (kind === "file") return dir === "" ? t`New file in the project` : t`New file in ${dir}/`;
    if (kind === "figure") return t`New figure in ${dir}/`;
    return dir === "" ? t`New manuscript in the project` : t`New manuscript in ${dir}/`;
  };
  const inTree: TreeNaming | undefined =
    creating !== undefined
      ? {
          at: { dir: creating.dir, folder: creating.kind === "folder" },
          label: newLabel(creating.kind, creating.dir),
          value:
            creating.kind === "file" || creating.kind === "folder"
              ? ""
              : creating.kind === "figure"
                ? `figure${FIGURE_SUFFIX}`
                : MANUSCRIPT_NAME,
          help: t`Enter to create, Esc to cancel`,
          onSubmit: submitCreate,
          onCancel: () => {
            setCreating(undefined);
            backToTree();
          },
          onLeave: () => setCreating(undefined),
        }
      : renaming !== undefined
        ? {
            at: { path: renaming },
            label: t`Rename ${baseName(renaming)}`,
            value: baseName(renaming),
            help: t`Enter to rename, Esc to cancel`,
            onSubmit: submitRename(entryOf(renaming) ?? { path: renaming, kind: "file" }),
            onCancel: () => finishRename(renaming),
            onLeave: () => setRenaming(undefined),
          }
        : undefined;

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
    for (const open of tabs.filter((tab) => isFileTab(tab) && extensionOf(tab) === ext))
      openAs(open, chosenViewer);
    openPath(path);
    return undefined;
  };

  const duplicate = (path: string) =>
    bridge.request("files.copy", { path }).then(
      (made) => {
        tree.refresh([made.path]);
        setFocusTo({ path: made.path });
        return made.path;
      },
      (failure: unknown) => {
        setTreeFailure(messageOf(failure));
        return undefined;
      },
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
    leaveTo: (place, path, make, cell) =>
      leave({
        place,
        path,
        ...(make === undefined ? {} : { make }),
        ...(cell === undefined ? {} : { cell }),
      }),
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
    copy,
    paste,
    newFile: (dir) => startCreate("file", dir),
    newFolder: (dir) => startCreate("folder", dir),
    rename: startRename,
    // The copy is there to be another thing: its name is asked for at once.
    duplicate: (path) => void duplicate(path).then((made) => made && startRename(made)),
    saveCopy: (path) => void duplicate(path).then((made) => made && openPath(made)),
    removeKept: setDeletingKept,
    remove: (path) => {
      const entry = entryOf(path);
      if (entry !== undefined) startDelete(entry);
    },
    importPdfs: goImport,
    openAside,
    close: (path) => closeTabs([path], now().current),
    closeOthers: (path) => {
      const { id, tabs } = groupOf(now());
      closeTabs(
        tabs.filter((other) => other !== path),
        id,
      );
    },
    closeRight: (path) => {
      const { id, tabs } = groupOf(now());
      closeTabs(tabs.slice(tabs.indexOf(path) + 1), id);
    },
    reveal: (path) => {
      setSearching(false);
      togglePanel("side", false);
      tree.reveal(path);
      setFocusTo({ path });
    },
  };

  /** Goes to a line of the file that is open where the person is now. */
  const goToLine = (path: string, line: number) =>
    setGoTo({ path, at: { line }, group: now().current });

  page.current = {
    openAsText: () => {
      const { active } = groupOf(now());
      if (active !== undefined) openAs(active, "text");
    },
    openAt: (path, line) => {
      openPath(path);
      if (line !== undefined) goToLine(path, line);
    },
    insertInto: (path, insert) => {
      openPath(path);
      setGoTo({ path, at: { insert }, group: now().current });
    },
    openCheck: (path) => openPath(checkTab(path)),
    openVersion: (version, beside) => (beside ? openAside : openPath)(versionTab(version)),
    leaveTo: actions.leaveTo,
    leaveFor,
    search: (words) => {
      togglePanel("side", false);
      setSearch({ ...NO_SEARCH, query: words });
      setSearching(true);
    },
    name: (asked) => {
      togglePanel("side", false);
      setSearching(false);
      setCreating(undefined);
      setRenaming(undefined);
      setNaming(asked);
    },
  };

  const review = live?.review;
  // A figure or a table is a text too, and it is not worked on as one.
  const asText = viewer?.id === "text" || viewer?.id === "markdown";
  const textPath =
    doc?.text === undefined || !asText || live?.versions !== undefined ? undefined : doc.path;
  const versioned = useHasVersions(textPath);
  const dockTabs: readonly TabSpec<DockTab>[] = [
    { id: "agent", label: t`Agent`, icon: "sparkle" },
    ...(live?.work === undefined
      ? []
      : [{ id: "work", label: live.work.label, icon: live.work.icon } as const]),
    ...(live?.work === undefined || live.work.besideDetails === true
      ? [{ id: "details", label: t`Details`, icon: "info" } as const]
      : []),
    ...(review === undefined
      ? []
      : [{ id: "review", label: t`Review`, icon: "comment", count: review.count } as const]),
    ...(live?.notes === undefined
      ? []
      : [{ id: "notes", label: t`Notes`, icon: "sticky-note" } as const]),
    ...(live?.versions === undefined && !versioned
      ? []
      : [{ id: "versions", label: t`Versions`, icon: "history" } as const]),
  ];
  const dockTab =
    chosenDock !== undefined && dockTabs.some((tab) => tab.id === chosenDock)
      ? chosenDock
      : live?.work !== undefined
        ? "work"
        : review !== undefined
          ? "review"
          : live?.notes !== undefined
            ? "notes"
            : "details";

  // "Ln 13, Col 38 · Plain text": where the caret is, when the text has one, and the kind of file.
  const kind = live?.kind?.text ?? described?.kind;
  const at =
    caret !== undefined && kind !== undefined
      ? t`Ln ${caret.line}, Col ${caret.column} · ${kind}`
      : kind;
  const kindRows = live?.kind?.rows;
  const status = {
    items: [
      ...(live?.status ?? []),
      ...(said === "" ? [] : [{ text: said, title: "", said: true }]),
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

  const newRows = (): readonly MenuRow[] => [
    { label: t`New file…`, icon: "file-plus", run: () => startCreate("file") },
    { label: t`New folder…`, icon: "folder-plus", run: () => startCreate("folder") },
    "-",
    {
      label: t`New manuscript`,
      icon: "file-text",
      sub: [
        { label: t`Article…`, run: () => startCreate("article") },
        { label: t`Report…`, run: () => startCreate("report") },
        { label: t`Thesis…`, run: () => startCreate("thesis") },
      ],
    },
    {
      label: t`New script`,
      icon: "file-code",
      run: () => runThere("notebook", t`New script`),
    },
    {
      label: t`New notebook`,
      icon: "notebook",
      run: () => leave({ place: "analysis" }),
    },
    {
      label: t`New figure of several panels…`,
      icon: "columns",
      run: () => startCreate("figure", FIGURE_FOLDER),
    },
  ];
  const searchFiles = () => {
    togglePanel("side", false);
    setSearching(true);
  };
  const filesRows = (): readonly MenuRow[] => [
    {
      label: t`Search in files…`,
      icon: "search",
      keys: "Ctrl+Shift+F",
      run: searchFiles,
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

  const backToTree = () => {
    const path = chosen?.path ?? active;
    if (path !== undefined) setFocusTo({ path });
  };
  const failure = tree.error ?? treeFailure;
  const alwaysChoices = always === undefined ? [] : viewersOf(always, actions.readOf(always));
  return (
    <>
      <aside className="sidepanel" aria-label={t`Files side panel`}>
        <div className="panel-head">
          <h2 className="panel-title">
            <Trans>Files</Trans>
          </h2>
          <MenuButton
            commands={t`Files`}
            className="btn btn-ghost btn-icon btn-sm"
            name={t`New`}
            title={t`New`}
            label={t`New`}
            rows={newRows}
          >
            <Icon name="plus" />
          </MenuButton>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={t`Search in files`}
            title={tipNow(t`Search in files (Ctrl+Shift+F)`)}
            onClick={searchFiles}
          >
            <Icon name="search" />
          </button>
          <MenuButton
            commands={t`Files`}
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
            documents={documents}
            state={search}
            onState={setSearch}
            onOpen={(path, line) => page.current?.openAt(path, line)}
            onBack={() => {
              setSearching(false);
              backToTree();
            }}
          />
        ) : (
          // biome-ignore lint/a11y/noStaticElementInteractions: what is dragged is moved from the menu and with the keys too
          <div className="panel-body" {...drag}>
            {failure !== undefined && <Failure>{failure}</Failure>}
            {naming !== undefined && (
              <NameField
                key={naming.label}
                label={naming.label}
                value={naming.value}
                help={naming.help}
                onSubmit={async (name) => {
                  const reason = await naming.submit(name);
                  if (reason !== undefined) return reason;
                  setNaming(undefined);
                  naming.closed();
                  return undefined;
                }}
                onCancel={() => {
                  setNaming(undefined);
                  naming.closed();
                }}
              />
            )}
            {tree.rows.length > 0 || inTree !== undefined ? (
              <FileTree
                naming={inTree}
                several={several}
                rows={tree.rows}
                selected={subject}
                focusTo={focusTo}
                onFocusRow={(entry) => setChosen({ path: entry.path, dir: entry.kind === "dir" })}
                onToggle={toggle}
                onOpen={open}
                onOpenAside={(entry) => openAside(entry.path)}
                onMenu={({ entry, x, y, opener }) =>
                  setMenu({
                    label: entry.path,
                    rows: several.picked.has(entry.path)
                      ? severalRows(entry.path, actions)
                      : treeRows({ kind: entry.kind, path: entry.path }, actions),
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
      </aside>
      <main className="main" aria-label={t`File viewer`}>
        {active === undefined ? (
          <Empty
            title={t`Open a file from the tree`}
            acts={
              <>
                <button className="btn" type="button" onClick={() => startCreate("file")}>
                  {t`New file…`}
                </button>
                <button className="btn" type="button" onClick={() => startCreate("article")}>
                  {t`New manuscript…`}
                </button>
              </>
            }
          >
            {t`Manuscripts, tables, pictures, code and PDFs open here, each in its own viewer.`}
          </Empty>
        ) : (
          <>
            <h1 className="sr-only" id="page-title">
              {active === undefined || isFileTab(active) ? active : tabName(active)}
            </h1>
            <Groups
              layout={layout}
              onEnter={(id) => change((all) => goToGroup(all, id))}
              render={(group) => (
                <FileGroup
                  group={group}
                  documents={documents}
                  host={helped[group.id]}
                  isCurrent={group.id === current}
                  live={lives[group.id]}
                  actions={actions}
                  checks={{ of: checkOf, ask: askCheck, leaveFor, say: setSaid }}
                  goTo={goTo?.group === group.id ? goTo : undefined}
                  onSelect={openPath}
                  onMenu={setMenu}
                  onAsk={askAbout}
                  compared={compared[group.id]}
                  onCompare={(next) => setCompared((all) => ({ ...all, [group.id]: next }))}
                />
              )}
            />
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
          id={panelId("dock", "agent")}
          aria-labelledby={tabId("dock", "agent")}
          hidden={dockTab !== "agent"}
        >
          {/* It stays while another tab shows: what was being written to the agent is not lost. */}
          <FileAgent
            path={subject}
            whole={checked === undefined ? undefined : t`Check of ${baseName(checked)}`}
            line={doc?.read?.format === "latex" ? caret?.line : undefined}
            agent={agent}
          />
        </div>
        {dockTab !== "agent" && (
          <div
            className="dock-body"
            role="tabpanel"
            id={panelId("dock", dockTab)}
            aria-labelledby={tabId("dock", dockTab)}
          >
            {check !== undefined ? (
              <CheckDetails
                state={check}
                onAsk={(asking) => askCheck(check.path, asking)}
                openAt={(path, line) => {
                  // The passage is read beside its finding when the manuscript is open on the other side.
                  change((all) => besides(all, path, check.path));
                  if (line !== undefined) goToLine(path, line);
                }}
                leaveFor={leaveFor}
              />
            ) : version !== undefined ? (
              <VersionDetails version={version} />
            ) : dockTab === "work" ? (
              live?.work?.panel
            ) : dockTab === "notes" ? (
              live?.notes?.panel
            ) : dockTab === "details" ? (
              <FileDetails document={doc} viewer={viewer} live={live} leaveFor={leaveFor} />
            ) : (
              <div className="dock-scroll">
                {dockTab !== "versions"
                  ? review?.panel
                  : (live?.versions?.panel ??
                    (doc && (
                      <FileVersions
                        key={doc.path}
                        document={doc}
                        host={hosts[current]}
                        against={
                          compared[current]?.path === doc.path ? compared[current]?.with : undefined
                        }
                        onCompare={(next) =>
                          setCompared((all) => ({
                            ...all,
                            [current]: next && { path: doc.path, with: next },
                          }))
                        }
                        say={setSaid}
                      />
                    )))}
              </div>
            )}
          </div>
        )}
      </aside>
      {closeAsk.dialog}
      {checkAsks !== undefined && (
        <CheckDialog
          asking={checkAsks.asking}
          state={checkOf(checkAsks.path)}
          onAsk={(asking) => askCheck(checkAsks.path, asking)}
        />
      )}
      {deleting && (
        <DeleteAsk
          name={deleting.entry.name}
          dir={deleting.entry.kind === "dir"}
          others={deleting.others.map(({ name, kind }) => (kind === "dir" ? `${name}/` : name))}
          unsaved={deleting.unsaved}
          path={
            deleting.others.length === 0 && deleting.entry.kind !== "dir"
              ? deleting.entry.path
              : undefined
          }
          onCancel={() => setDeleting(undefined)}
          onConfirm={confirmDelete}
        />
      )}
      {deletingKept !== undefined && (
        <KeptAsk
          path={deletingKept}
          revision={documents.state(deletingKept).document?.read.revision}
          onClose={() => setDeletingKept(undefined)}
          onDeleted={() => {
            for (const { id, tabs } of now().groups)
              if (tabs.includes(deletingKept)) dropTab(deletingKept, id);
            setDeletingKept(undefined);
          }}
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
