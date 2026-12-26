import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useEffect, useState } from "react";
import { useBridge, useEvent } from "../bridge/bridge";

export type ReferenceFacts = Methods["library.source"]["result"];

/** What each reference is, by its qualified id; one the libraries do not have is null. */
export function useReferences(refs: readonly string[]): ReadonlyMap<string, ReferenceFacts | null> {
  const bridge = useBridge();
  const [known, setKnown] = useState<ReadonlyMap<string, ReferenceFacts | null>>(new Map());
  const [round, setRound] = useState(0);
  useEvent("library.changed", () => setRound((now) => now + 1));
  const wanted = [...new Set(refs)].sort().join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks again after the library changed
  useEffect(() => {
    let live = true;
    for (const qualifiedRef of wanted === "" ? [] : wanted.split("\n"))
      void bridge
        .request("library.source", { qualifiedRef })
        .catch(() => null)
        .then((facts) => {
          if (live) setKnown((now) => new Map([...now, [qualifiedRef, facts]]));
        });
    return () => {
      live = false;
    };
  }, [bridge, wanted, round]);
  return known;
}
