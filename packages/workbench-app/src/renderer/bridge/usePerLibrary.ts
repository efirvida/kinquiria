import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent } from "./bridge";

type Location = Methods["library.libraries"]["result"]["path"][number];
type PerLibrary = {
  [M in keyof Methods]: { libraryId: string } extends Methods[M]["params"] ? M : never;
}[keyof Methods];

/**
 * The same question asked of every readable library of the project, by library. One that fails keeps its last answer and
 * says why; the others are not lost to it. Read again when a library, its vocabulary or the project changes.
 */
export function usePerLibrary<M extends PerLibrary>(
  method: M,
  path: readonly Location[],
  active = true,
) {
  const bridge = useBridge();
  const [read, setRead] = useState<ReadonlyMap<string, Methods[M]["result"]>>(new Map());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [version, setVersion] = useState(0);
  const again = () => setVersion((n) => n + 1);
  useEvent("taxonomy.changed", again);
  useEvent("vocabulary.changed", again);
  useEvent("discover.citations.changed", again);
  useEvent("library.changed", again);
  useEvent("project.changed", again);
  const ids = path
    .filter(({ status }) => status === "ok" || status === "unnamed")
    .map(({ id }) => id)
    .join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` reads again
  useEffect(() => {
    if (!active || ids === "") return;
    let current = true;
    const without = (map: ReadonlyMap<string, string>, id: string) =>
      new Map([...map].filter(([key]) => key !== id));
    for (const libraryId of ids.split("\n"))
      bridge.request(method, { libraryId } as Methods[M]["params"]).then(
        (result) => {
          if (!current) return;
          setRead((now) => new Map(now).set(libraryId, result));
          setErrors((now) => (now.has(libraryId) ? without(now, libraryId) : now));
        },
        (failure: unknown) =>
          current && setErrors((now) => new Map(now).set(libraryId, messageOf(failure))),
      );
    return () => {
      current = false;
    };
  }, [bridge, method, ids, active, version]);
  return { read, errors };
}
