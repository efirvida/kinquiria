import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import type { DocumentPlace, DocumentStore } from "../files/documents";
import { followRename } from "../files/newEntry";
import { ConsoleStore } from "./consoles";

/** A change of these paths can add or take away a script: a `.py`, or a folder. */
const touchesScripts = (paths: readonly string[]): boolean =>
  paths.some((path) => /\.py$/i.test(path) || !/\.[^/.]+$/.test(path));

/**
 * The scripts of Analysis (ADR-0073): the ones of the project, the open ones, and the consoles they run in, kept above the view as the open
 * notebooks are. Their text is in the buffers of Files: a script open in both places is one text.
 */
export function useScripts(enabled: boolean, documents: DocumentStore) {
  const bridge = useBridge();
  const list = useRequest("scripts.list", enabled ? {} : null);
  const { reload } = list;
  useEvent("files.changed", ({ paths }) => {
    if (enabled && touchesScripts(paths)) reload();
  });

  const [tabs, setTabs] = useState<readonly string[]>([]);
  const [active, setActive] = useState<string>();
  const now = useRef({ tabs, active });
  now.current = { tabs, active };
  const place = useMemo<DocumentPlace>(
    () => ({
      paths: () => now.current.tabs,
      moved(from, to) {
        const next = followRename(now.current.tabs, now.current.active, from, to);
        setTabs(next.tabs);
        setActive(next.active);
      },
    }),
    [],
  );
  useEffect(() => documents.place(place), [documents, place]);
  useSyncExternalStore(documents.subscribe, documents.snapshot);

  const open = useCallback(
    (path: string) => {
      setTabs((current) => (current.includes(path) ? current : [...current, path]));
      setActive(path);
      void documents.open(path);
    },
    [documents],
  );
  const close = useCallback(
    (path: string) => {
      if (!documents.openElsewhere(path, place)) documents.close(path);
      const { tabs, active } = now.current;
      const at = tabs.indexOf(path);
      const rest = tabs.filter((other) => other !== path);
      setTabs(rest);
      if (active === path) setActive(rest[at] ?? rest[at - 1]);
    },
    [documents, place],
  );

  const consoles = useMemo(
    () => new ConsoleStore({ read: (id) => bridge.request("console.read", { console: id }) }),
    [bridge],
  );
  useSyncExternalStore(consoles.subscribe, consoles.snapshot);
  useEvent("console.entry", ({ entry }) => consoles.entry(entry));
  useEvent("console.output", ({ console, id, output }) => consoles.output(console, id, output));
  useEvent("console.output.clear", ({ console, id, wait }) => consoles.clear(console, id, wait));
  useEvent("console.cleared", ({ console }) => void consoles.cleared(console));
  useEvent("console.kernel", ({ console }) => void consoles.refreshKernel(console));
  useEvent("environments.changed", () => void consoles.refreshKernel());

  /** The console each open script runs in, as the server said the last time it was asked. */
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({});
  const choose = useCallback(
    (path: string, console: string) =>
      setChosen((current) =>
        current[path] === console ? current : { ...current, [path]: console },
      ),
    [],
  );

  return {
    list,
    documents,
    tabs,
    active,
    open,
    close,
    /** Closing it here would lose text: it has some that is not saved, and Files does not have it open. */
    loses: (path: string) =>
      documents.dirtyPaths([path]).length > 0 && !documents.openElsewhere(path, place),
    isDirty: (path: string) => documents.dirtyPaths([path]).length > 0,
    consoles,
    consoleOf: (path: string): string | undefined => chosen[path],
    choose,
  };
}

export type ScriptSession = ReturnType<typeof useScripts>;
