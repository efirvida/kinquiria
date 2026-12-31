import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { BridgeProvider, messageOf, useBridge, useEvent, useRequest } from "../../../bridge/bridge";
import { openPage } from "../../../bridge/native";
import { refusalOf } from "../../../bridge/refusal";
import { goFile, HREF } from "../../../route";
import { useLooking } from "../../../shell/looking";
import { Asking } from "../../../ui/Asking";
import { copyText } from "../../../ui/clipboard";
import { Failure } from "../../../ui/Failure";
import { Icon } from "../../../ui/Icon";
import { Menu, MenuButton, type MenuPoint, type MenuRow } from "../../../ui/Menu";
import { type Come, Opening } from "../../../ui/Opening";
import { tipNow } from "../../../ui/own-keys";
import { useDockDefault } from "../../../ui/panels";
import { baseName, dirName, formatBytes } from "../../../ui/paths";
import { panelId, TabPanel, Tabs } from "../../../ui/Tabs";
import { unsavedGuard } from "../../../unsaved";
import { ModeSwitch } from "../../../viewers/shared/ModeSwitch";
import type { HostApi, LiveContributions } from "../../../viewers/types";
import type { Against } from "../../files/Compare";
import { useOpenFile } from "../../files/FileGroup";
import { FileTree, type TreeNaming } from "../../files/FileTree";
import { FileViewer } from "../../files/FileViewer";
import { checkName, checkRename, reasonOf } from "../../files/newEntry";
import { OpenFiles } from "../../files/OpenFiles";
import type { Entry } from "../../files/types";
import { filesUnsaved } from "../../files/unsaved";
import { useCloseAsk } from "../../files/useCloseAsk";
import { useFileTree } from "../../files/useFileTree";
import { NotebookShell } from "../../notebook/NotebookShell";
import { notebookUnsaved } from "../../notebook/unsaved";
import type { DockTab } from "../Dock";
import type { Fresh } from "../fresh";
import { isNotebook, isScript } from "../kinds";
import { RunSplit } from "../toolbar";
import { CopyFromProject } from "./CopyFromProject";
import { CopyToProject } from "./CopyToProject";
import { useFarNotebooks } from "./FarNotebooks";
import { RunWith, useFarRuns } from "./FarRuns";
import { isTerminalKey } from "./FarTerminal";
import { farPath, ownPath } from "./far-bridge";
import { ModulesButton } from "./Modules";
import { PlaceButton, usePlaceAsks } from "./PlaceButton";
import { TerminalButton, UnderFile } from "./UnderFile";
import { type ModulesThere, useBatchHelp } from "./useBatchHelp";
import type { FarFolders, FarSession } from "./useFarFolders";
import { useFollowed } from "./useFollowed";

const TABS = "far";
/** With the editor, which comes with the first script. */
const FarScript = lazy(() =>
  import("./FarScript").then((module) => ({ default: module.FarScript })),
);

/** `batch`: a script of the queue, begun. */
type NewThere = "file" | "folder" | "batch";

/** Analysis in a folder of another computer (analysis-folder.html): the tree and the editor of Files, over the files of there. */
export function FarFolder({ far, session }: { far: FarFolders; session: FarSession }) {
  // The modules of there are known once: the list that is asked again is also what helps to write a script.
  const [modules, setModules] = useState<ModulesThere>();
  const asks = usePlaceAsks(far);
  // What chooses the place asks the application, and what is under it asks the folder.
  const place = (
    <>
      <PlaceButton far={far} asks={asks} />
      <ModulesButton folder={session.folder} onChanged={far.reload} onKnown={setModules} />
    </>
  );
  const own = useBridge();
  return (
    <BridgeProvider value={session.bridge}>
      <Page
        session={session}
        project={own}
        asking={far.asking}
        modules={modules}
        onModules={setModules}
        onAnother={() => asks.ask("another")}
        place={<BridgeProvider value={own}>{place}</BridgeProvider>}
      />
    </BridgeProvider>
  );
}

function Page({
  session,
  project,
  asking,
  modules,
  onModules,
  onAnother,
  place,
}: {
  session: FarSession;
  project: WorkbenchBridge;
  asking: { current: boolean };
  modules: ModulesThere | undefined;
  onModules(found: ModulesThere): void;
  /** The machine of the folder ended: another one is asked for. */
  onAnother(): void;
  place: React.ReactNode;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const tree = useFileTree();
  const { folder, documents, tabs, active, open } = session;
  // A notebook is not a text: it has its own cells, kept with those of the other folders.
  const notebooks = useFarNotebooks();
  const { doc: cells, runs: cellRuns } = notebooks.session;
  const notebook =
    active !== undefined && isNotebook(active) ? farPath(folder.id, active) : undefined;
  const { open: openCells } = cells;
  useEffect(() => {
    if (notebook !== undefined) openCells(notebook);
  }, [notebook, openCells]);
  const fresh = useRef<Fresh>(undefined);
  const [dockTab, setDockTab] = useState<DockTab>("results");
  useLooking(active === undefined ? {} : { file: { path: active, folder: folder.id } });
  const {
    document: doc,
    error,
    viewer,
  } = useOpenFile(documents, notebook === undefined ? active : undefined);
  useDockDefault(380);
  const [chosen, setChosen] = useState<Pick<Entry, "path" | "kind">>();
  const [naming, setNaming] = useState<
    { readonly make: NewThere; readonly dir: string } | { readonly rename: Entry }
  >();
  const [deleting, setDeleting] = useState<Entry>();
  const [copying, setCopying] = useState<Pick<Entry, "path" | "name" | "kind">>();
  const [sends, setSends] = useState(false);
  const [copied, setCopied] = useState<{ readonly path: string; readonly isFile: boolean }>();
  const [compared, setCompared] = useState<{ readonly path: string; readonly with: Against }>();
  const [menu, setMenu] = useState<{ entry: Entry; at: MenuPoint; opener: HTMLElement }>();
  const [focusTo, setFocusTo] = useState<{ path: string }>();
  const closeAsk = useCloseAsk();
  const runs = useFarRuns(folder.id);
  useFollowed(project, folder.id, runs.runs, tree.follow);
  const { batches, help } = useBatchHelp(folder, modules, onModules);
  const [runsWith, setRunsWith] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [sending, setSending] = useState(false);
  const runnable = active !== undefined && doc?.format === "text";
  /** What the viewer on the screen adds to the page. */
  const [live, setLive] = useState<LiveContributions>();
  /** How much is here of each file that is coming. */
  const [come, setCome] = useState<Readonly<Record<string, Come>>>({});
  useEvent("folders.reading", ({ id, path, bytes, of }) => {
    if (id === folder.id) setCome((all) => ({ ...all, [path]: { bytes, of } }));
  });
  /** The large files that the person asked for. */
  const [fetching, setFetching] = useState<ReadonlySet<string>>(new Set());
  const fetchWhole = async (path: string) => {
    const during = (is: boolean) =>
      setFetching((now) => new Set([...now].filter((one) => one !== path).concat(is ? path : [])));
    setRefused(undefined);
    setCome(({ [path]: _, ...rest }) => rest);
    during(true);
    try {
      await bridge.request("folders.fetch", { id: folder.id, path });
      await documents.state(path).document?.reload();
    } catch (error) {
      if (refusalOf(error).code !== "stopped") setRefused(messageOf(error));
    } finally {
      during(false);
    }
  };
  const way = useRequest("folders.line", runnable ? { id: folder.id, path: active } : null);
  const line = way.data?.line;
  /** What just ran is what is shown under the file. */
  const toFront = (part: "console" | "runs") => {
    session.setFront(part);
    if (session.terminal !== undefined) session.setTerminal("behind");
  };
  /** What is on the screen is what runs: it is saved first, and a save that fails is settled first. */
  const run = async (written: string) => {
    if (active === undefined || sending) return;
    setRefused(undefined);
    setSending(true);
    try {
      if (!(await documents.saved(active))) return;
      const { runs: made } = await bridge.request("folders.run", {
        id: folder.id,
        path: active,
        line: written,
      });
      runs.choose(made[0]);
      toFront("runs");
      way.reload();
    } finally {
      setSending(false);
    }
  };
  const runNow = () => {
    if (line !== undefined) run(line).catch((error: unknown) => setRefused(messageOf(error)));
  };
  const questioning = closeAsk.open;
  useEffect(() => {
    asking.current = questioning;
    return () => {
      asking.current = false;
    };
  }, [asking, questioning]);

  // Nothing says from there that a file changed: it is looked at when the person comes back to the application.
  const { reload } = tree;
  useEffect(() => {
    const look = () => {
      reload();
      void documents.changed(documents.openPaths());
    };
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  });

  /** Its tab goes, with what was not saved in it. */
  const drop = (path: string) => {
    if (isNotebook(path)) {
      cellRuns.closeNotebook(farPath(folder.id, path));
      cells.close(farPath(folder.id, path));
    }
    session.close(path);
  };
  const close = (path: string) => {
    if (questioning || unsavedGuard.isLeaving()) return;
    const its = isNotebook(path) ? cells.docOf(farPath(folder.id, path)) : undefined;
    const loses =
      its === undefined
        ? filesUnsaved(documents, documents.dirtyPaths([path]))
        : its.state.dirty
          ? [notebookUnsaved(its, ownPath)]
          : [];
    if (loses.length === 0) drop(path);
    else closeAsk.begin({ documents: loses, proceed: () => drop(path) });
  };
  const before = useRef<HTMLElement>(undefined);
  const terminalNow = () => document.querySelector<HTMLElement>("main .tm textarea");
  const openTerminal = () => {
    const now = document.activeElement;
    if (now instanceof HTMLElement) before.current = now;
    session.setTerminal("shown");
    terminalNow()?.focus();
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const inTerminal = event.target instanceof Element && event.target.closest(".tm") !== null;
      if (isTerminalKey(event)) {
        event.preventDefault();
        if (inTerminal) before.current?.focus();
        else openTerminal();
        return;
      }
      // Its keys are of the shell: there, Ctrl+W takes a word away.
      if (inTerminal) return;
      if (event.key === "F5" && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        if (!event.repeat) runNow();
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (active === undefined || (key !== "w" && key !== "s")) return;
      event.preventDefault();
      if (key === "w") close(active);
      else if (notebook === undefined) void documents.state(active).document?.save();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // A viewer reads its file again when its host is another one: it stays the same while the page is drawn again.
  const latestOpen = useRef(open);
  latestOpen.current = open;
  const host = useMemo<HostApi>(
    () => ({
      files: documents,
      isCurrent: () => true,
      showDock: () => undefined,
      openAt: (path) => latestOpen.current(path),
      insertInto: () => undefined,
      openCheck: () => undefined,
      openVersion: () => undefined,
      openAsText: () => undefined,
      leaveTo: () => undefined,
      leaveFor: (_, go) => go(),
      search: () => undefined,
      name: () => undefined,
      ask: () => Promise.resolve(false),
      askWith: () => Promise.resolve(),
      openPage: (url) => openPage(bridge, url),
      openInSystem: undefined,
      request: (method, params) => bridge.request(method, params),
      contribute: (contributions) => {
        setLive(contributions);
        return () => setLive((now) => (now === contributions ? undefined : now));
      },
      publishCells: () => undefined,
      publishSelection: () => undefined,
      help,
    }),
    [bridge, documents, help],
  );

  const dirOf = (entry: Pick<Entry, "path" | "kind"> | undefined): string =>
    entry === undefined ? "" : entry.kind === "dir" ? entry.path : dirName(entry.path);
  const make = (kind: NewThere, dir: string) => {
    if (dir !== "") tree.reveal(`${dir}/.`);
    setNaming({ make: kind, dir });
  };
  const duplicate = async (path: string) => {
    setRefused(undefined);
    try {
      const copy = await bridge.request("folders.duplicate", { id: folder.id, path });
      tree.refresh([copy.path]);
      setNaming({ rename: { path: copy.path, name: baseName(copy.path), kind: "file" } });
    } catch (failure) {
      setRefused(messageOf(failure));
    }
  };
  const made = async (name: string): Promise<string | undefined> => {
    if (naming === undefined || !("make" in naming)) return undefined;
    const { make: kind, dir } = naming;
    // With no ending of its own, it has the usual one.
    const whole =
      kind === "batch" && name.trim() !== "" && !name.includes(".") ? `${name.trim()}.slurm` : name;
    const checked = checkName(whole, kind === "folder" ? kind : "file", dir);
    if ("error" in checked) return checked.error;
    const { path } = checked;
    try {
      if (kind === "folder") await bridge.request("files.mkdir", { path });
      else if (kind === "batch")
        await bridge.request("folders.create", { id: folder.id, path, batch: true });
      else await bridge.request("files.create", { path });
    } catch (failure) {
      return reasonOf(messageOf(failure), whole.trim(), dir);
    }
    setNaming(undefined);
    tree.reveal(path);
    tree.refresh([path]);
    setFocusTo({ path });
    if (kind !== "folder") open(path);
    return undefined;
  };
  const renamed = (entry: Entry) => async (name: string) => {
    const checked = checkRename(name, entry);
    if ("error" in checked) return checked.error;
    if (!("unchanged" in checked)) {
      const own = farPath(folder.id, entry.path);
      const before = cells.tabs
        .filter((path) => path === own || path.startsWith(`${own}/`))
        .flatMap((path) => cells.docOf(path) ?? []);
      for (const one of before)
        if (one.state.dirty && !(await one.save()))
          return t`Save it first: what you wrote was not saved.`;
      try {
        await bridge.request("files.rename", { from: entry.path, to: checked.path });
      } catch (failure) {
        return reasonOf(messageOf(failure), name.trim(), dirName(entry.path));
      }
      // An open notebook is read again under its new name.
      for (const { path } of before) {
        cellRuns.closeNotebook(path);
        cells.close(path);
      }
      session.moved(entry.path, checked.path);
      tree.rename(entry.path, checked.path);
    }
    setNaming(undefined);
    setFocusTo({ path: "unchanged" in checked ? entry.path : checked.path });
    return undefined;
  };
  const copyPath = (path: string) => void copyText(`${folder.path.replace(/\/$/, "")}/${path}`);
  const rowsOf = (entry: Entry): readonly MenuRow[] => [
    ...(entry.kind === "dir" ? [] : [{ label: t`Open`, run: () => open(entry.path) }]),
    { label: t`Copy to the project…`, run: () => setCopying(entry) },
    "-",
    { label: t`New file…`, run: () => make("file", dirOf(entry)) },
    { label: t`New folder…`, run: () => make("folder", dirOf(entry)) },
    "-",
    { label: t`Rename…`, keys: "F2", run: () => setNaming({ rename: entry }) },
    ...(entry.kind === "dir"
      ? []
      : [{ label: t`Duplicate`, run: () => void duplicate(entry.path) }]),
    { label: t`Delete…`, keys: "Del", run: () => setDeleting(entry) },
    "-",
    { label: t`Copy path`, keys: "Ctrl+Alt+C", run: () => copyPath(entry.path) },
  ];
  const toggle = (entry: Entry) =>
    tree.rows.find((row) => row.entry.path === entry.path)?.expanded
      ? tree.collapse(entry.path)
      : tree.expand(entry.path);
  const brought = copied !== undefined && (
    <p className="notice is-ok" role="status">
      <Icon name="check" />
      <span>
        <Trans>Copied to {copied.path}.</Trans>
      </span>
      {copied.isFile && (
        <a
          className="cite"
          href={HREF.files}
          onClick={(event) => {
            event.preventDefault();
            goFile(copied.path);
          }}
        >
          <Trans>Open it in the project</Trans>
        </a>
      )}
    </p>
  );
  const field: Omit<TreeNaming, "onCancel" | "onLeave"> | undefined =
    naming === undefined
      ? undefined
      : "rename" in naming
        ? {
            at: { path: naming.rename.path },
            label: t`Rename ${naming.rename.name}`,
            value: naming.rename.name,
            help: t`Enter to rename, Esc to cancel`,
            onSubmit: renamed(naming.rename),
          }
        : {
            at: { dir: naming.dir, folder: naming.make === "folder" },
            label:
              naming.make === "batch"
                ? t`New batch script in ${naming.dir === "" ? folder.name : naming.dir}/`
                : naming.make === "file"
                  ? t`New file in ${naming.dir === "" ? folder.name : naming.dir}/`
                  : t`New folder in ${naming.dir === "" ? folder.name : naming.dir}/`,
            value: "",
            help: t`Enter to create, Esc to cancel`,
            onSubmit: made,
          };
  const isDirty = (path: string) =>
    isNotebook(path)
      ? cells.isDirty(farPath(folder.id, path))
      : documents.state(path).document?.dirty === true;
  const openFiles = (
    <OpenFiles
      prefix={TABS}
      paths={tabs}
      active={active}
      dirty={isDirty}
      onSelect={open}
      onClose={close}
    />
  );
  const under = (console?: React.ReactNode) => (
    <UnderFile session={session} runs={runs} console={console} onFailure={setRefused} />
  );
  const save = doc?.dirty === true && (
    <button
      className="btn btn-sm"
      type="button"
      title={tipNow(t`Save (Ctrl+S)`)}
      disabled={doc.saving}
      onClick={() => void doc.save()}
    >
      <Trans>Save</Trans>
    </button>
  );
  /** The columns of a chart that is drawn, as in Files; nothing else is beside a file here. */
  const beside = notebook === undefined ? live?.work : undefined;
  const { setBeside } = session;
  const besideOf = beside === undefined ? undefined : active;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page changes the session, that is another object each time
  useEffect(() => setBeside(besideOf), [besideOf]);
  const sendingTo = sending ? t`It is being sent to ${folder.computer}.` : undefined;
  const said = (
    <>
      {refused !== undefined && (
        <Failure>
          <span>{refused}</span>
        </Failure>
      )}
      {brought}
    </>
  );
  const openTabs = (
    <>
      <div className="tabbar fx-head">
        {openFiles}
        <div className="tabbar-end">{save}</div>
      </div>
      {said}
    </>
  );
  return (
    <>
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
            rows={[
              { label: t`New file…`, icon: "file", run: () => make("file", dirOf(chosen)) },
              ...(batches
                ? [
                    {
                      label: t`New batch script…`,
                      icon: "file-code" as const,
                      run: () => make("batch", dirOf(chosen)),
                    },
                  ]
                : []),
              { label: t`New folder…`, icon: "folder", run: () => make("folder", dirOf(chosen)) },
              "-",
              { label: t`Copy from the project…`, icon: "arrow-up", run: () => setSends(true) },
            ]}
          >
            <Icon name="plus" />
          </MenuButton>
        </div>
        {place}
        <TerminalButton onOpen={openTerminal} />
        <div className="panel-body">
          {tree.error !== undefined ? (
            <div className="notice is-warn" role="alert">
              <Icon name="alert" />
              <div>
                <p>{tree.error}</p>
                <div className="card-actions">
                  {tree.code === "machine_ended" ? (
                    <button className="btn btn-sm" type="button" onClick={onAnother}>
                      <Trans>Get another machine…</Trans>
                    </button>
                  ) : (
                    <button className="btn btn-sm" type="button" onClick={tree.reload}>
                      <Trans>Try again</Trans>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : tree.rows.length > 0 || field !== undefined ? (
            <FileTree
              naming={
                field && {
                  ...field,
                  onLeave: () => setNaming(undefined),
                  onCancel: () => {
                    setNaming(undefined);
                    if (naming !== undefined && "rename" in naming)
                      setFocusTo({ path: naming.rename.path });
                  },
                }
              }
              label={t`Files of ${folder.name}`}
              rows={tree.rows}
              selected={active}
              focusTo={focusTo}
              onFocusRow={setChosen}
              onToggle={toggle}
              onOpen={(entry) => open(entry.path)}
              onOpenAside={(entry) => open(entry.path)}
              onMenu={({ entry, x, y, opener }) => setMenu({ entry, at: { x, y }, opener })}
              onRename={(entry) => setNaming({ rename: entry })}
              onDelete={setDeleting}
              onCopyPath={(entry) => copyPath(entry.path)}
            />
          ) : (
            <p className="empty">
              {tree.ready ? <Trans>This folder is empty.</Trans> : <Trans>Loading…</Trans>}
            </p>
          )}
        </div>
      </aside>
      {active !== undefined && notebook !== undefined ? (
        cells.path === notebook && (
          <BridgeProvider value={notebooks.bridge}>
            <NotebookShell
              session={notebooks.session}
              tabs={
                <>
                  <div className="tabbar fx-head">{openFiles}</div>
                  {said}
                </>
              }
              fresh={fresh}
              dockTab={dockTab}
              onDockTab={setDockTab}
              elsewhere={{
                folder,
                project,
                panel: panelId(TABS, active),
                under: <BridgeProvider value={bridge}>{under()}</BridgeProvider>,
                onTerminal: openTerminal,
              }}
            />
          </BridgeProvider>
        )
      ) : active !== undefined && isScript(active) && doc?.text !== undefined ? (
        <Suspense fallback={<main className="main">{openTabs}</main>}>
          <FarScript
            key={active}
            path={active}
            session={session}
            elsewhere={{
              folder,
              project,
              panel: panelId(TABS, active),
              onTerminal: openTerminal,
            }}
            dockTab={dockTab}
            onDockTab={setDockTab}
            tabs={openTabs}
            program={{
              blocked:
                sendingTo ??
                (doc?.conflict !== undefined
                  ? t`The file changed outside the application`
                  : line === undefined
                    ? t`Loading…`
                    : undefined),
              run: runNow,
              runWith: () => setRunsWith(true),
            }}
            onBlock={() => toFront("console")}
            under={under}
          />
        </Suspense>
      ) : (
        <main className="main" aria-label={t`File viewer`}>
          <h1 className="sr-only">{active ?? folder.name}</h1>
          {active === undefined ? (
            <>
              {brought}
              <p className="fx-empty">
                <Trans>Choose a file in the list to open it here.</Trans>
              </p>
            </>
          ) : (
            <>
              <div className="tabbar fx-head">
                {openFiles}
                <div className="tabbar-end">
                  <ModeSwitch modes={live?.modes} />
                  {save}
                  {line !== undefined && (
                    <RunSplit
                      label={t`Run`}
                      title={tipNow(t`Run it on ${folder.computer} (F5)`)}
                      blocked={sendingTo}
                      items={() => [
                        { label: t`Run`, icon: "play", keys: "F5", run: runNow },
                        { label: t`Run with…`, icon: "sliders", run: () => setRunsWith(true) },
                      ]}
                      onRun={runNow}
                    />
                  )}
                </div>
              </div>
              {said}
              <TabPanel
                prefix={TABS}
                id={active}
                className={compared?.path === active ? "tab-fill is-comparing" : "tab-fill"}
                focusable={!viewer?.scrolls}
              >
                {doc?.format === "binary" && fetching.has(active) ? (
                  <Opening path={active} come={come[active] ?? { bytes: 0, of: doc.read.bytes }}>
                    <button
                      className="btn btn-sm"
                      type="button"
                      onClick={() =>
                        void bridge.request("folders.unfetch", { id: folder.id, path: active })
                      }
                    >
                      <Trans>Stop</Trans>
                    </button>
                  </Opening>
                ) : doc?.format === "binary" ? (
                  <div className="fx-empty">
                    <p>
                      {doc.read.limit === undefined ? (
                        <Trans>This kind of file is not opened here.</Trans>
                      ) : (
                        t`${baseName(active)} has ${formatBytes(doc.read.bytes)}. It stays on ${folder.computer} until you ask for it.`
                      )}
                    </p>
                    <div className="card-actions">
                      {doc.read.limit !== undefined && (
                        <button
                          className="btn btn-sm"
                          type="button"
                          onClick={() => void fetchWhole(active)}
                        >
                          <Trans>Open it here</Trans>
                        </button>
                      )}
                      <button
                        className={
                          doc.read.limit === undefined ? "btn btn-sm" : "btn btn-sm btn-ghost"
                        }
                        type="button"
                        onClick={() =>
                          setCopying({ path: active, name: baseName(active), kind: "file" })
                        }
                      >
                        <Trans>Copy to the project…</Trans>
                      </button>
                    </div>
                  </div>
                ) : (
                  <FileViewer
                    key={active}
                    path={active}
                    come={come[active]}
                    document={doc}
                    viewer={viewer}
                    host={host}
                    error={error}
                    goTo={undefined}
                    limited={
                      doc?.format === "text" && (
                        <Trans>
                          <b>Read only.</b> Files over 2 MB open for reading. This is the end of the
                          file.
                        </Trans>
                      )
                    }
                    comparing={compared?.path === active ? compared.with : undefined}
                    onCompare={(against) =>
                      setCompared(
                        against === undefined ? undefined : { path: active, with: against },
                      )
                    }
                  />
                )}
              </TabPanel>
            </>
          )}
          {under()}
        </main>
      )}
      {beside !== undefined && (
        <aside className="dock" aria-label={t`Dock`}>
          <Tabs
            prefix="dock"
            label={t`Dock panels`}
            tabs={[{ id: "work", label: beside.label, icon: beside.icon }]}
            selected="work"
            onSelect={() => undefined}
          />
          <TabPanel prefix="dock" id="work" className="dock-body" focusable={false}>
            {beside.panel}
          </TabPanel>
        </aside>
      )}
      {menu !== undefined && (
        <Menu
          label={menu.entry.path}
          rows={rowsOf(menu.entry)}
          at={menu.at}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus) menu.opener.focus();
          }}
        />
      )}
      {sends && (
        <BridgeProvider value={project}>
          <CopyFromProject
            folder={folder}
            into={dirOf(chosen)}
            onCopied={(path) => {
              setSends(false);
              tree.reveal(path);
              // The folders on the way may be new too.
              const parts = path.split("/");
              tree.refresh(parts.map((_, at) => parts.slice(0, at + 1).join("/")));
              setFocusTo({ path });
            }}
            onClose={() => setSends(false)}
          />
        </BridgeProvider>
      )}
      {copying !== undefined && (
        <CopyToProject
          folder={folder}
          entry={copying}
          onCopied={(path) => {
            setCopied({ path, isFile: copying.kind === "file" });
            setCopying(undefined);
          }}
          onClose={() => setCopying(undefined)}
        />
      )}
      {deleting !== undefined && (
        <Asking
          title={t`Delete ${deleting.name}?`}
          alert
          danger
          look="an-dialog"
          note={
            deleting.kind === "dir"
              ? t`It is deleted on ${folder.computer}, for good. Only an empty folder can be deleted.`
              : t`It is deleted on ${folder.computer}, for good.`
          }
          go={t`Delete`}
          onCancel={() => setDeleting(undefined)}
          onGo={async () => {
            const { path } = deleting;
            await bridge.request("files.delete", { path });
            for (const one of tabs) if (one === path || one.startsWith(`${path}/`)) drop(one);
            tree.refresh([path]);
            setDeleting(undefined);
          }}
        >
          {null}
        </Asking>
      )}
      {runsWith && line !== undefined && (
        <RunWith folder={folder} line={line} onRun={run} onClose={() => setRunsWith(false)} />
      )}
      {closeAsk.dialog}
    </>
  );
}
