import type { Events, Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../../bridge/bridge";
import { type UnsavedDocument, unsavedGuard } from "../../../unsaved";
import { DocumentStore } from "../../files/documents";
import { followRename } from "../../files/newEntry";
import { filesUnsaved } from "../../files/unsaved";
import { notebookUnsaved } from "../../notebook/unsaved";
import { ConsoleStore, followConsoles } from "../../scripts/consoles";
import { isNotebook, isScript } from "../kinds";
import { neighbour } from "../tabs";
import { useFarNotebooks } from "./FarNotebooks";
import { farBridge, farPath, ownPath } from "./far-bridge";

export type Folder = Methods["folders.list"]["result"]["folders"][number];
interface Tabs {
  readonly tabs: readonly string[];
  readonly active: string | undefined;
  /** The terminal of the folder, when there is one: on the screen, or behind what was run. */
  readonly terminal?: "shown" | "behind" | undefined;
  /** Of what is under the file besides it: the console of a script, or what was run as a program. */
  readonly front: "console" | "runs";
  /** The file whose viewer has something beside it, as the columns of a chart. */
  readonly beside?: string | undefined;
}
const NONE: Tabs = { tabs: [], active: undefined, front: "console" };
const CHOSEN = "kinquiria.analysis.place";

/** A folder of another computer with what is open in it. */
export interface FarSession extends Tabs {
  readonly folder: Folder;
  /** Of its files. */
  readonly bridge: WorkbenchBridge;
  readonly documents: DocumentStore;
  /** What ran in the console of the folder, which its scripts share. */
  readonly consoles: ConsoleStore;
  /** What is on the screen runs in a session of Python, whose dock has what it holds, or its viewer has something beside it. */
  readonly hasDock: boolean;
  setBeside(path: string | undefined): void;
  open(path: string): void;
  close(path: string): void;
  moved(from: string, to: string): void;
  setTerminal(next: Tabs["terminal"]): void;
  setFront(next: Tabs["front"]): void;
}

/**
 * Where the analysis is: the project, or a folder of another computer (ADR-0108, decision 14). What is open in each folder, and its
 * text that is not saved, stays while the person is in another place, as in Files.
 */
export function useFarFolders(enabled: boolean) {
  const bridge = useBridge();
  const list = useRequest("folders.list", enabled ? {} : null);
  // One that is added or taken out changes whose folders can be opened.
  useEvent("computers.changed", list.reload);
  const { doc: cells, runs: cellRuns } = useFarNotebooks().session;
  const [chosen, setChosen] = useState(() => localStorage.getItem(CHOSEN) ?? undefined);
  const [open, setOpen] = useState<Readonly<Record<string, Tabs>>>({});
  const latest = useRef(open);
  latest.current = open;
  const kept = useRef(
    new Map<
      string,
      Pick<FarSession, "bridge" | "documents" | "consoles"> & { readonly unfollow: () => void }
    >(),
  );
  /** The files of a folder: one store for each, for as long as the application is open. */
  const filesOf = useCallback(
    (id: string) => {
      const found = kept.current.get(id);
      if (found !== undefined) return found;
      const its = farBridge(bridge, id);
      const consoles = new ConsoleStore({
        read: (console) => its.request("console.read", { console }),
      });
      const documents = new DocumentStore(its);
      const follows = [
        followConsoles(its, consoles),
        its.subscribe(({ event, data }) => {
          if (event !== "files.changed") return;
          const { paths, revisions } = data as Events["files.changed"];
          void documents.changed(paths, revisions);
        }),
      ];
      const made = {
        bridge: its,
        documents,
        consoles,
        unfollow: () => {
          for (const unfollow of follows) unfollow();
        },
      };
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

  const cellsIn = (one: string, path = "") =>
    cells.tabs.filter((each) => each.startsWith(farPath(one, path)));
  /** What is open in a folder goes, with what was not saved in it. */
  const forget = (one: string) => {
    kept.current.get(one)?.unfollow();
    kept.current.delete(one);
    for (const path of cellsIn(one)) {
      cellRuns.closeNotebook(path);
      cells.close(path);
    }
    setOpen(({ [one]: _, ...rest }) => rest);
    unsavedGuard.changed();
  };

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
    const { bridge: its, documents, consoles } = filesOf(folder.id);
    const { active, beside } = open[folder.id] ?? NONE;
    return {
      folder,
      bridge: its,
      documents,
      consoles,
      ...(open[folder.id] ?? NONE),
      hasDock:
        active !== undefined && (isNotebook(active) || isScript(active) || beside === active),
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
      setBeside: (beside) => change((now) => (now.beside === beside ? now : { ...now, beside })),
      setFront: (front) => change((now) => ({ ...now, front })),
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
    /** The settings of the project keep it on this computer: no other folder is opened, and nothing goes to these. */
    stays: list.data?.stays === true,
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
      forget(one);
      list.reload();
    },
    forget,
    /** What would be lost with a folder: its texts and its notebooks. */
    unsavedIn(one: string): UnsavedDocument[] {
      const documents = kept.current.get(one)?.documents;
      return [
        ...(documents === undefined
          ? []
          : filesUnsaved(documents, documents.dirtyPaths(open[one]?.tabs ?? []))),
        ...cellsIn(one).flatMap((path) => {
          const its = cells.docOf(path);
          return its?.state.dirty === true ? [notebookUnsaved(its, ownPath)] : [];
        }),
      ];
    },
  };
}
export type FarFolders = ReturnType<typeof useFarFolders>;
