import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useEvent } from "../../bridge/bridge";
import type { DocumentHandle, HostApi } from "../types";
import type { Build } from "./build";
import { type BuildSession, sessionOf } from "./session";

/** How long after a change of the project the server is asked whether the PDF is still of now. */
const RECORDS_MS = 400;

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
  const build = useSyncExternalStore(session.subscribe, session.snapshot);
  // The PDF prints what the project keeps: when that changes and the text does not, the PDF is as out of date as after an edit.
  const [changes, setChanges] = useState(0);
  const changed = useCallback(() => setChanges((n) => n + 1), []);
  useEvent("files.changed", changed);
  useEvent("ledger.changed", changed);
  useEvent("library.changed", changed);
  const settled = build.result.state === "built" && build.phase === "still" && !build.stale;
  const { root } = structure;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` is what makes the answer stale.
  useEffect(() => {
    if (!settled) return;
    let live = true;
    // The files of a build are announced one by one: it is asked once, when they are all there.
    const timer = window.setTimeout(
      () =>
        void host.request("manuscript.outdated", { path: root }).then(
          (answer) => {
            if (live && answer.changed && answer.state !== undefined) session.records(answer.state);
          },
          () => undefined,
        ),
      RECORDS_MS,
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [host, session, root, settled, changes]);
  return { structure, session, build };
}
