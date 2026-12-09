import { useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent } from "../../bridge/bridge";

/** The kinds of search that show progress (discover.html `RUNS`): a person's search, a saved search, an expansion. */
export type OperationKind = "search" | "saved" | "expand";
/** What a row says (discover.html `STATUS`). */
export type RowState = "asking" | "done" | "limited" | "unavailable" | "failed" | "cancelled";
export interface Row {
  readonly name: string;
  /** The provider's id, to match its events; absent for an expansion's two counters. */
  readonly id?: string;
  readonly state: RowState;
  readonly returned: number;
  /** What the row's bar counts up to: works asked of a provider, or the requests of the budget. */
  readonly asked?: number;
  /** Works that match in all, when the provider says so. */
  readonly total?: number;
}
export interface Operation {
  readonly kind: OperationKind;
  readonly searchId: string;
  readonly title: string;
  readonly over: string;
  readonly sub: string;
  readonly rows: readonly Row[];
  readonly phase: "running" | "cancelled";
}
/** What a caller says about the work it starts, before any event arrives. */
export interface Start {
  readonly kind: OperationKind;
  readonly title: string;
  readonly over: string;
  readonly sub: string;
  readonly rows: readonly Row[];
}
/** The works a person's search asks of each provider. */
export const ASKED_PER_PROVIDER = 100;

const STATE_OF_STATUS: Readonly<Record<string, RowState>> = {
  ok: "done",
  budget_exhausted: "done",
  rate_limited: "limited",
  unavailable: "unavailable",
  unsupported_query: "unavailable",
  failed: "failed",
};
const settled = (state: RowState) => state !== "asking" && state !== "limited";

/** Nothing started: one more operation was refused. The counts are the server's, read from its words. */
export interface Refused {
  readonly running: number;
  readonly most: number;
  readonly message: string;
}
const busyOf = (message: string): Refused => {
  const found = /(\d+) discovery operations are already running \(at most (\d+) at once\)/.exec(
    message,
  );
  return { running: Number(found?.[1] ?? 0), most: Number(found?.[2] ?? 0), message };
};

/**
 * The one search in progress, as discover.html draws it: a row per provider (or the two counters of an
 * expansion) filled by `discover.progress` events under a `searchId` this hook makes, a Cancel that calls
 * `discover.cancel`, the cancelled state and the refusal when the most that can run at once already do.
 */
export function useOperation() {
  const bridge = useBridge();
  const [operation, setOperation] = useState<Operation>();
  const [refused, setRefused] = useState<Refused>();
  const current = useRef<string | undefined>(undefined);
  const counter = useRef(0);
  useEvent("discover.progress", (event) => {
    if (event.searchId !== current.current) return;
    setOperation((now) => {
      if (!now || now.searchId !== event.searchId || now.phase !== "running") return now;
      if (event.operation === "expand") {
        const finished = event.kind === "finished";
        return {
          ...now,
          rows: now.rows.map((row, index) => ({
            ...row,
            state: finished ? "done" : "asking",
            returned: (index === 0 ? event.used : event.fetched) ?? row.returned,
            ...(index === 0 && event.budget !== undefined ? { asked: event.budget } : {}),
          })),
        };
      }
      return {
        ...now,
        rows: now.rows.map((row) => {
          if (row.id !== event.provider) return row;
          const state: RowState =
            event.kind === "finished" ? (STATE_OF_STATUS[event.status ?? ""] ?? "done") : "asking";
          return {
            ...row,
            state,
            returned: event.returned ?? row.returned,
            ...(event.total === undefined ? {} : { total: event.total }),
          };
        }),
      };
    });
  });
  /**
   * Run `call` under a fresh `searchId`. Resolves `{ value }`, or `{}` when the person cancelled it or it was
   * refused as busy (both are shown here, not thrown); any other failure is thrown for the caller to show.
   */
  const run = async <T>(start: Start, call: (searchId: string) => Promise<T>) => {
    const searchId = `ui-${Date.now().toString(36)}-${++counter.current}`;
    current.current = searchId;
    setRefused(undefined);
    setOperation({ ...start, searchId, phase: "running" });
    try {
      const value = await call(searchId);
      setOperation(undefined);
      return { value } as { value?: T };
    } catch (failure) {
      const { code } = refusalOf(failure);
      if (code === "cancelled") {
        setOperation((now) =>
          now?.searchId === searchId
            ? {
                ...now,
                phase: "cancelled",
                rows: now.rows.map((row) =>
                  settled(row.state) ? row : { ...row, state: "cancelled" },
                ),
              }
            : now,
        );
        return {} as { value?: T };
      }
      setOperation(undefined);
      if (code === "busy") {
        setRefused(busyOf(messageOf(failure)));
        return {} as { value?: T };
      }
      throw failure;
    }
  };
  const cancel = async () => {
    const id = current.current;
    if (id === undefined || operation?.phase !== "running") return;
    // The call under this id ends with `cancelled`; `run` shows it.
    await bridge.request("discover.cancel", { searchId: id }).catch(() => undefined);
  };
  return { operation, refused, run, cancel, running: operation?.phase === "running" };
}
export type Operations = ReturnType<typeof useOperation>;
