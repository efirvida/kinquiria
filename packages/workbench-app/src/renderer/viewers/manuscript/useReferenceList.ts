import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { messageOf } from "../../bridge/refusal";
import type { HostApi } from "../types";
import type { PickerKind } from "./references";

type Results = Methods["manuscript.references"]["result"];
type ResultOf<K extends PickerKind> = Extract<Results, { type: K }>;

/**
 * What the project keeps of one type (`manuscript.references`), read when `wanted` and again whenever a project file changes: a
 * note made, a kept file rewritten, a ledger committed are all files of the project, and `files.changed` is their announcement.
 */
export function useReferenceList<K extends PickerKind>(
  host: HostApi,
  type: K,
  wanted: boolean,
): { result: ResultOf<K> | undefined; error: string | undefined } {
  const [state, setState] = useState<{ result?: ResultOf<K>; error?: string }>({});
  const [again, setAgain] = useState(0);
  useEvent(
    "files.changed",
    useCallback(() => setAgain((n) => n + 1), []),
  );
  // A library can be outside the project.
  useEvent(
    "ledger.changed",
    useCallback(() => setAgain((n) => n + 1), []),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` is what makes the list stale.
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    host.request("manuscript.references", { type }).then(
      (result) => live && setState({ result: result as ResultOf<K> }),
      (error: unknown) => live && setState({ error: messageOf(error) }),
    );
    return () => {
      live = false;
    };
  }, [host, type, wanted, again]);
  return { result: state.result, error: state.error };
}
