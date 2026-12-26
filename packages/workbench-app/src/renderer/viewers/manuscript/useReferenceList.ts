import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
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
  const asked = useRef(0);
  const shown = useRef(0);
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
    const turn = ++asked.current;
    // Files change many times in a row: an answer on its way is still shown, unless a newer one came before it.
    const show = (next: typeof state) => {
      if (turn < shown.current) return;
      shown.current = turn;
      setState(next);
    };
    host.request("manuscript.references", { type }).then(
      (result) => show({ result: result as ResultOf<K> }),
      (error: unknown) => show({ error: messageOf(error) }),
    );
  }, [host, type, wanted, again]);
  // Another type is another list: nothing of the one before is shown for it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: leaving a type or a host is what the cleanup is for.
  useEffect(
    () => () => {
      shown.current = asked.current + 1;
    },
    [host, type],
  );
  return { result: state.result, error: state.error };
}
