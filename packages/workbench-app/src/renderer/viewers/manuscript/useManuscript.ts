import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { DocumentHandle, HostApi } from "../types";
import type { Build } from "./build";
import { type BuildSession, sessionOf } from "./session";

export type Structure = Methods["manuscript.structure"]["result"];

/** The manuscript the open file belongs to (`manuscript.structure`, read again when the file is saved), and its builds. */
export function useManuscript(
  host: HostApi,
  document: DocumentHandle,
): { structure: Structure; session: BuildSession; build: Build } {
  const { path, revision, text, conflict, read } = document;
  const [found, setFound] = useState<Structure>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` is what makes the answer stale.
  useEffect(() => {
    let live = true;
    host.request("manuscript.structure", { path }).then(
      (structure) => live && setFound(structure),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [host, path, revision]);
  const structure = useMemo(
    () =>
      found ?? {
        root: path,
        files: [path],
        labels: [],
        floats: [],
        uses: [],
        outline:
          read.format === "latex"
            ? read.facts.outline.map((item) => ({ ...item, file: path }))
            : [],
      },
    [found, path, read],
  );
  const session = sessionOf(host.files, structure.root);
  useEffect(() => session.brings(structure.files), [session, structure.files]);
  useEffect(() => void session.learn(), [session]);
  useEffect(() => {
    if (text !== undefined) session.text(path, text);
  }, [session, path, text]);
  // The person chose a version of a file that had changed outside: what they chose is built.
  const blocked = conflict !== undefined;
  const [was, setWas] = useState(blocked);
  useEffect(() => {
    if (was === blocked) return;
    setWas(blocked);
    if (!blocked) session.edited();
  }, [was, blocked, session]);
  return {
    structure,
    session,
    build: useSyncExternalStore(session.subscribe, session.snapshot),
  };
}
