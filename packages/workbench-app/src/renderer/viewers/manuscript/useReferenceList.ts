import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { messageOf } from "../../bridge/refusal";
import type { HostApi } from "../types";
import type { PickerKind } from "./references";

type Result = Methods["manuscript.references"]["result"];

/**
 * The project's references of one type (`manuscript.references`), read again whenever a project file changes: a note made,
 * a kept file rewritten, a ledger committed are all files of the project, and `files.changed` is their announcement.
 */
export function useReferenceList(host: HostApi, type: PickerKind | undefined) {
  const [state, setState] = useState<{ result?: Result; error?: string }>({});
  const [again, setAgain] = useState(0);
  const asked = useRef(0);
  useEvent(
    "files.changed",
    useCallback(() => setAgain((n) => n + 1), []),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` is what makes the list stale.
  useEffect(() => {
    if (type === undefined) return;
    const ask = ++asked.current;
    host.request("manuscript.references", { type }).then(
      (result) => ask === asked.current && setState({ result }),
      (error: unknown) => ask === asked.current && setState({ error: messageOf(error) }),
    );
  }, [host, type, again]);
  const result = state.result?.type === type ? state.result : undefined;
  return { result, error: state.error };
}
