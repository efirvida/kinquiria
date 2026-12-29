import type {
  EventName,
  Events,
  MethodName,
  Methods,
  WorkbenchBridge,
} from "@kinquiria/workbench-server/protocol";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { projectCache } from "./project-cache";
import { lineOf, messageOf } from "./refusal";

/** What puts a note to use: a map, another note, a manuscript or a claim. */
export type NoteUse = Methods["notes.read"]["result"]["backlinks"][number];

const BridgeContext = createContext<WorkbenchBridge | null>(null);
export const BridgeProvider = BridgeContext.Provider;

export function useBridge(): WorkbenchBridge {
  const bridge = useContext(BridgeContext);
  if (!bridge) throw new Error("no bridge: render inside <BridgeProvider>");
  return projectCache(bridge).bridge;
}

/** What a refusal says to the person, in their language: there is one, in `refusal.ts`. */
export { lineOf, messageOf };

/**
 * What a client acts on in a refusal: the `code`, for a conflict the file's current revision, and for a note in use what
 * uses it. They survive the transport (browser mode) and the preload (Electron) as properties of the error.
 */
export function refusalOf(error: unknown): {
  code?: string;
  revision?: string;
  uses?: readonly NoteUse[];
} {
  if (typeof error !== "object" || error === null) return {};
  const { code, data } = error as { code?: unknown; data?: unknown };
  const revision =
    typeof data === "object" && data !== null && "revision" in data ? data.revision : undefined;
  const uses = typeof data === "object" && data !== null && "uses" in data ? data.uses : undefined;
  return {
    ...(typeof code === "string" ? { code } : {}),
    ...(typeof revision === "string" ? { revision } : {}),
    ...(Array.isArray(uses) ? { uses } : {}),
  };
}

export interface Request<T> {
  data: T | undefined;
  error: string | undefined;
  loading: boolean;
  reload(): void;
}

/**
 * What `read` answers, asked once per distinct `key` and again on `reload()` or when the project changes; `null` asks
 * nothing. The previous answer stays on screen while the next one loads, and a late answer is dropped. For what takes
 * several methods; one method alone is `useRequest`.
 */
export function useReading<T>(
  key: string,
  read: ((request: WorkbenchBridge["request"]) => Promise<T>) | null,
): Request<T> {
  const bridge = useBridge();
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(read !== null);
  const [version, setVersion] = useState(0);
  const retries = useRef(0);

  // A different question starts with a fresh allowance of retries.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the question
  useEffect(() => {
    retries.current = 0;
  }, [key]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `read`; `version` is the reload trigger
  useEffect(() => {
    if (read === null) {
      setData(undefined);
      setError(undefined);
      setLoading(false);
      return;
    }
    let current = true;
    setLoading(true);
    read((method, params) => bridge.request(method, params)).then(
      (result) => {
        if (!current) return;
        retries.current = 0;
        setData(result);
        setError(undefined);
        setLoading(false);
      },
      (failure: unknown) => {
        if (!current) return;
        // The data changed while this read was in flight (the cache drops such an answer): ask again.
        if (refusalOf(failure).code === "project_changed" && retries.current < 3) {
          retries.current++;
          setVersion((value) => value + 1);
          return;
        }
        retries.current = 0;
        setError(messageOf(failure));
        setLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [bridge, key, read === null, version]);

  const asks = read !== null;
  useEffect(
    () =>
      bridge.subscribe((event) => {
        if (event.event !== "project.changed") return;
        retries.current = 0;
        setData(undefined);
        setError(undefined);
        setLoading(asks);
        setVersion((value) => value + 1);
      }),
    [bridge, asks],
  );

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { data, error, loading, reload };
}

/** The answer of one method to `params`, as `useReading` keeps it; `null` asks nothing. */
export function useRequest<M extends MethodName>(
  method: M,
  params: Methods[M]["params"] | null,
): Request<Methods[M]["result"]> {
  const bridge = useBridge();
  const key = JSON.stringify([method, params]);
  const reading = useReading<Methods[M]["result"]>(
    key,
    params === null ? null : (request) => request(method, params),
  );
  const again = reading.reload;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `method` and `params`
  const reload = useCallback(() => {
    projectCache(bridge).invalidate(method, params);
    again();
  }, [bridge, key, again]);
  return { ...reading, reload };
}

/** Run `handler` for every `name` event while the component is mounted. */
export function useEvent<E extends EventName>(name: E, handler: (data: Events[E]) => void): void {
  const bridge = useBridge();
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(
    () =>
      bridge.subscribe((event) => {
        if (event.event === name) latest.current(event.data as Events[E]);
      }),
    [bridge, name],
  );
}
