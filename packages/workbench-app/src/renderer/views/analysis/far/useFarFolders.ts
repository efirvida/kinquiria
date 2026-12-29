import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBridge, useRequest } from "../../../bridge/bridge";
import { unsavedGuard } from "../../../unsaved";
import { DocumentStore } from "../../files/documents";
import { followRename } from "../../files/newEntry";
import { filesUnsaved } from "../../files/unsaved";
import { isNotebook } from "../kinds";
import { neighbour } from "../tabs";
import { useFarNotebooks } from "./FarNotebooks";
import { farBridge, farPath } from "./far-bridge";

export type Folder = Methods["folders.list"]["result"]["folders"][number];
interface Tabs {
  readonly tabs: readonly string[];
  readonly active: string | undefined;
  /** The terminal of the folder, when there is one: on the screen, or behind what was run. */
  readonly terminal?: "shown" | "behind" | undefined;
}
const NONE: Tabs = { tabs: [], active: undefined };
const CHOSEN = "kinquiria.analysis.place";

/** A folder of another computer with what is open in it. */
export interface FarSession extends Tabs {
  readonly folder: Folder;
  /** Of its files. */
  readonly bridge: WorkbenchBridge;
  readonly documents: DocumentStore;
  /** What is on the screen is a notebook: the dock has what its kernel holds. */
  readonly inCells: boolean;
  open(path: string): void;
  close(path: string): void;
  moved(from: string, to: string): void;
  setTerminal(next: Tabs["terminal"]): void;
}

/**
 * Where the analysis is: the project, or a folder of another computer (ADR-0108, decision 14). What is open in each folder, and its
 * text that is not saved, stays while the person is in another place, as in Files.
 */
export function useFarFolders(enabled: boolean) {
  const bridge = useBridge();
  const list = useRequest("folders.list", enabled ? {} : null);
  const { doc: cells, runs: cellRuns } = useFarNotebooks().session;
  const [chosen, setChosen] = useState(() => localStorage.getItem(CHOSEN) ?? undefined);
  const [open, setOpen] = useState<Readonly<Record<string, Tabs>>>({});
  const latest = useRef(open);
  latest.current = open;
  const kept = useRef(new Map<string, Pick<FarSession, "bridge" | "documents">>());
  /** The files of a folder: one store for each, for as long as the application is open. */
  const filesOf = useCallback(
    (id: string) => {
      const found = kept.current.get(id);
      if (found !== undefined) return found;
      const its = farBridge(bridge, id);
      const made = { bridge: its, documents: new DocumentStore(its) };
      made.documents.place({ paths: () => latest.current[id]?.tabs ?? [] });
      kept.current.set(id, made);
      return made;
    },
    [bridge],
  );

  const asking = useRef(false);
  useEffect(
    () =>
      unsavedGuard.register({
        documents: () =>
          [...kept.current].flatMap(([id, { documents }]) =>
            filesUnsaved(documents, documents.dirtyPaths(latest.current[id]?.tabs ?? [])),
          ),
        asking: () => asking.current,
      }),
    [],
  );

  const folders = list.data?.folders ?? [];
  const folder = folders.find(({ id }) => id === chosen);
  const id = folder?.id;
  const change = useCallback(
    (next: (now: Tabs) => Tabs) => {
      if (id !== undefined) setOpen((all) => ({ ...all, [id]: next(all[id] ?? NONE) }));
    },
    [id],
  );
  const session = useMemo((): FarSession | undefined => {
    if (folder === undefined) return undefined;
    const { bridge: its, documents } = filesOf(folder.id);
    const { active } = open[folder.id] ?? NONE;
    return {
      folder,
      bridge: its,
      documents,
      ...(open[folder.id] ?? NONE),
      inCells: active !== undefined && isNotebook(active),
      open: (path) =>
        change(({ tabs, ...rest }) => ({
          ...rest,
          tabs: tabs.includes(path) ? tabs : [...tabs, path],
          active: path,
        })),
      close(path) {
        documents.close(path);
        change(({ tabs, active, ...rest }) => ({
          ...rest,
          tabs: tabs.filter((one) => one !== path),
          active: active === path ? neighbour(tabs, path) : active,
        }));
      },
      moved(from, to) {
        documents.moved(from, to);
        change(({ tabs, active, ...rest }) => ({
          ...rest,
          ...followRename(tabs, active, from, to),
        }));
      },
      setTerminal: (terminal) => change((now) => ({ ...now, terminal })),
    };
  }, [folder, open, filesOf, change]);
  const documents = session?.documents;
  useEffect(() => documents?.subscribe(unsavedGuard.changed), [documents]);

  return {
    folders,
    /** The computers whose folders can be opened. */
    computers: list.data?.computers ?? [],
    /** Those that give a machine for the folder. */
    machines: list.data?.machines ?? [],
    reload: list.reload,
    /** The chosen folder; with nothing, the analysis is in the project. */
    session,
    asking,
    choose(next: string | undefined) {
      setChosen(next);
      if (next === undefined) localStorage.removeItem(CHOSEN);
      else localStorage.setItem(CHOSEN, next);
    },
    async remove(one: string) {
      await bridge.request("folders.remove", { id: one });
      kept.current.delete(one);
      for (const path of cells.tabs.filter((path) => path.startsWith(farPath(one, "")))) {
        cellRuns.closeNotebook(path);
        cells.close(path);
      }
      setOpen(({ [one]: _, ...rest }) => rest);
      list.reload();
      unsavedGuard.changed();
    },
  };
}
export type FarFolders = ReturnType<typeof useFarFolders>;
