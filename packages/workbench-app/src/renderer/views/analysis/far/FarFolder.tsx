import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BridgeProvider, messageOf, useBridge } from "../../../bridge/bridge";
import { openPage } from "../../../bridge/native";
import { Asking } from "../../../ui/Asking";
import { copyText } from "../../../ui/clipboard";
import { Icon } from "../../../ui/Icon";
import { Menu, MenuButton, type MenuPoint, type MenuRow } from "../../../ui/Menu";
import { baseName, dirName } from "../../../ui/paths";
import { TabPanel } from "../../../ui/Tabs";
import { unsavedGuard } from "../../../unsaved";
import type { HostApi } from "../../../viewers/types";
import type { Against } from "../../files/Compare";
import { useOpenFile } from "../../files/FileGroup";
import { FileTree } from "../../files/FileTree";
import { FileViewer } from "../../files/FileViewer";
import { NameField } from "../../files/NameField";
import { checkName, checkRename, reasonOf } from "../../files/newEntry";
import { OpenFiles } from "../../files/OpenFiles";
import type { Entry } from "../../files/types";
import { filesUnsaved } from "../../files/unsaved";
import { useCloseAsk } from "../../files/useCloseAsk";
import { useFileTree } from "../../files/useFileTree";
import { PlaceButton } from "./PlaceButton";
import type { FarFolders, FarSession } from "./useFarFolders";

const TABS = "far";

/** Analysis in a folder of another computer (analysis-folder.html): the tree and the editor of Files, over the files of there. */
export function FarFolder({ far, session }: { far: FarFolders; session: FarSession }) {
  // What chooses the place asks the application, and what is under it asks the folder.
  const place = <PlaceButton far={far} />;
  const own = useBridge();
  return (
    <BridgeProvider value={session.bridge}>
      <Page
        key={session.folder.id}
        session={session}
        asking={far.asking}
        place={<BridgeProvider value={own}>{place}</BridgeProvider>}
      />
    </BridgeProvider>
  );
}

function Page({
  session,
  asking,
  place,
}: {
  session: FarSession;
  asking: { current: boolean };
  place: React.ReactNode;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const tree = useFileTree();
  const { folder, documents, tabs, active, open } = session;
  const { document: doc, error, viewer } = useOpenFile(documents, active);
  const [chosen, setChosen] = useState<Pick<Entry, "path" | "kind">>();
  const [naming, setNaming] = useState<
    { readonly make: "file" | "folder"; readonly dir: string } | { readonly rename: Entry }
  >();
  const [deleting, setDeleting] = useState<Entry>();
  const [compared, setCompared] = useState<{ readonly path: string; readonly with: Against }>();
  const [menu, setMenu] = useState<{ entry: Entry; at: MenuPoint; opener: HTMLElement }>();
  const [focusTo, setFocusTo] = useState<{ path: string }>();
  const closeAsk = useCloseAsk();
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

  const close = useCallback(
    (path: string) => {
      if (questioning || unsavedGuard.isLeaving()) return;
      if (documents.dirtyPaths([path]).length === 0) return session.close(path);
      closeAsk.begin({
        documents: filesUnsaved(documents, [path]),
        proceed: () => session.close(path),
      });
    },
    [questioning, documents, session, closeAsk],
  );
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (active === undefined || (key !== "w" && key !== "s")) return;
      event.preventDefault();
      if (key === "w") close(active);
      else void documents.state(active).document?.save();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, close, documents]);

  const host = useMemo<HostApi>(
    () => ({
      files: documents,
      isCurrent: () => true,
      showDock: () => undefined,
      openAt: (path) => open(path),
      insertInto: () => undefined,
      openCheck: () => undefined,
      leaveTo: () => undefined,
      leaveFor: (_, go) => go(),
      search: () => undefined,
      name: () => undefined,
      ask: () => Promise.resolve(false),
      askWith: () => Promise.resolve(),
      openPage: (url) => openPage(bridge, url),
      openInSystem: undefined,
      request: (method, params) => bridge.request(method, params),
      contribute: () => () => undefined,
      publishCells: () => undefined,
      publishSelection: () => undefined,
    }),
    [bridge, documents, open],
  );

  const dirOf = (entry: Pick<Entry, "path" | "kind"> | undefined): string =>
    entry === undefined ? "" : entry.kind === "dir" ? entry.path : dirName(entry.path);
  const make = (kind: "file" | "folder", dir: string) => setNaming({ make: kind, dir });
  const made = async (name: string): Promise<string | undefined> => {
    if (naming === undefined || !("make" in naming)) return undefined;
    const { make: kind, dir } = naming;
    const checked = checkName(name, kind, dir);
    if ("error" in checked) return checked.error;
    const { path } = checked;
    try {
      if (kind === "folder") await bridge.request("files.mkdir", { path });
      else await bridge.request("files.create", { path });
    } catch (failure) {
      return reasonOf(messageOf(failure), name.trim(), dir);
    }
    setNaming(undefined);
    tree.reveal(path);
    tree.refresh([path]);
    setFocusTo({ path });
    if (kind === "file") open(path);
    return undefined;
  };
  const renamed = (entry: Entry) => async (name: string) => {
    const checked = checkRename(name, entry);
    if ("error" in checked) return checked.error;
    if (!("unchanged" in checked)) {
      try {
        await bridge.request("files.rename", { from: entry.path, to: checked.path });
      } catch (failure) {
        return reasonOf(messageOf(failure), name.trim(), dirName(entry.path));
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
    ...(entry.kind === "dir"
      ? []
      : [{ label: t`Open`, run: () => open(entry.path) }, "-" as const]),
    { label: t`New file…`, run: () => make("file", dirOf(entry)) },
    { label: t`New folder…`, run: () => make("folder", dirOf(entry)) },
    "-",
    { label: t`Rename…`, keys: "F2", run: () => setNaming({ rename: entry }) },
    { label: t`Delete…`, keys: "Del", run: () => setDeleting(entry) },
    "-",
    { label: t`Copy path`, keys: "Ctrl+Alt+C", run: () => copyPath(entry.path) },
  ];
  const toggle = (entry: Entry) =>
    tree.rows.find((row) => row.entry.path === entry.path)?.expanded
      ? tree.collapse(entry.path)
      : tree.expand(entry.path);
  const field =
    naming === undefined
      ? undefined
      : "rename" in naming
        ? {
            label: t`Rename ${naming.rename.name}`,
            value: naming.rename.name,
            help: t`Enter to rename, Esc to cancel`,
            submit: renamed(naming.rename),
          }
        : {
            label:
              naming.make === "file"
                ? t`New file in ${naming.dir === "" ? folder.name : naming.dir}/`
                : t`New folder in ${naming.dir === "" ? folder.name : naming.dir}/`,
            value: "",
            help: t`Enter to create, Esc to cancel`,
            submit: made,
          };
  return (
    <>
      <aside className="sidepanel" aria-label={t`Analysis side panel`}>
        <div className="panel-head">
          <h2 className="panel-title">
            <Trans>Analysis</Trans>
          </h2>
          <MenuButton
            look="analysis"
            className="btn btn-ghost btn-icon btn-sm"
            label={t`New`}
            name={t`New`}
            title={t`New`}
            rows={[
              { label: t`New file…`, icon: "file", run: () => make("file", dirOf(chosen)) },
              { label: t`New folder…`, icon: "folder", run: () => make("folder", dirOf(chosen)) },
            ]}
          >
            <Icon name="plus" />
          </MenuButton>
        </div>
        {place}
        <div className="panel-body">
          {field !== undefined && (
            <NameField
              key={field.label}
              label={field.label}
              value={field.value}
              help={field.help}
              onSubmit={field.submit}
              onCancel={() => setNaming(undefined)}
            />
          )}
          {tree.error !== undefined ? (
            <div className="notice is-warn" role="alert">
              <Icon name="alert" />
              <div>
                <p>{tree.error}</p>
                <div className="card-actions">
                  <button className="btn btn-sm" type="button" onClick={tree.reload}>
                    <Trans>Try again</Trans>
                  </button>
                </div>
              </div>
            </div>
          ) : tree.rows.length > 0 ? (
            <FileTree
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
      <main className="main" aria-label={t`File viewer`}>
        <h1 className="sr-only">{active ?? folder.name}</h1>
        {active === undefined ? (
          <p className="fx-empty">
            <Trans>Choose a file in the list to open it here.</Trans>
          </p>
        ) : (
          <>
            <div className="tabbar fx-head">
              <OpenFiles
                prefix={TABS}
                paths={tabs}
                active={active}
                dirty={(path) => documents.state(path).document?.dirty === true}
                onSelect={open}
                onClose={close}
              />
              <div className="tabbar-end">
                {doc?.dirty === true && (
                  <button
                    className="btn btn-sm"
                    type="button"
                    title={t`Save (Ctrl+S)`}
                    disabled={doc.saving}
                    onClick={() => void doc.save()}
                  >
                    <Trans>Save</Trans>
                  </button>
                )}
              </div>
            </div>
            <TabPanel
              prefix={TABS}
              id={active}
              className={compared?.path === active ? "tab-fill is-comparing" : "tab-fill"}
              focusable={!viewer?.scrolls}
            >
              {doc?.format === "binary" ? (
                <p className="fx-empty">
                  <Trans>This file is not a text, and it is not opened here.</Trans>
                </p>
              ) : (
                <FileViewer
                  key={active}
                  document={doc}
                  viewer={viewer}
                  host={host}
                  error={error}
                  goTo={undefined}
                  limited={
                    <Trans>
                      <b>Read only.</b> Files over 2 MB open for reading. This is the end of the
                      file.
                    </Trans>
                  }
                  comparing={compared?.path === active ? compared.with : undefined}
                  onCompare={(against) =>
                    setCompared(against === undefined ? undefined : { path: active, with: against })
                  }
                />
              )}
            </TabPanel>
          </>
        )}
      </main>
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
            if (tabs.includes(path)) session.close(path);
            tree.refresh([path]);
            setDeleting(undefined);
          }}
        >
          {null}
        </Asking>
      )}
      {closeAsk.dialog}
    </>
  );
}
