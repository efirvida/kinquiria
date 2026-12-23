import type {
  EventName,
  Events,
  MethodName,
  Methods,
  WorkbenchBridge,
} from "@kinquiria/workbench-server/protocol";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { projectCache } from "./project-cache";

/** What puts a note to use: a map that has it on its canvas, or another note that links to it. */
export type NoteUse = Methods["notes.read"]["result"]["backlinks"][number];

const BridgeContext = createContext<WorkbenchBridge | null>(null);
export const BridgeProvider = BridgeContext.Provider;

export function useBridge(): WorkbenchBridge {
  const bridge = useContext(BridgeContext);
  if (!bridge) throw new Error("no bridge: render inside <BridgeProvider>");
  return projectCache(bridge).bridge;
}

/** The bridge rejects with `code: message`; the person reads the message. */
export function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^[a-z_]+: /, "");
}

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
 * Ask the server once per distinct `params` and again on `reload()`. Pass `null` to ask nothing.
 * The previous answer stays on screen while the next one loads, and a late answer is dropped.
 */
export function useRequest<M extends MethodName>(
  method: M,
  params: Methods[M]["params"] | null,
): Request<Methods[M]["result"]> {
  const bridge = useBridge();
  const key = JSON.stringify(params);
  const [data, setData] = useState<Methods[M]["result"]>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(params !== null);
  const [version, setVersion] = useState(0);
  const retries = useRef(0);

  // A different question starts with a fresh allowance of retries.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `params`
  useEffect(() => {
    retries.current = 0;
  }, [method, key]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `params`; `version` is the reload trigger
  useEffect(() => {
    if (params === null) {
      setData(undefined);
      setLoading(false);
      return;
    }
    let current = true;
    setLoading(true);
    bridge.request(method, params).then(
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
        if (
          (failure as { code?: unknown } | null)?.code === "project_changed" &&
          retries.current < 3
        ) {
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
  }, [bridge, method, key, version]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `params`
  useEffect(
    () =>
      bridge.subscribe((event) => {
        if (event.event !== "project.changed") return;
        retries.current = 0;
        setData(undefined);
        setError(undefined);
        setLoading(params !== null);
        setVersion((value) => value + 1);
      }),
    [bridge, key],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `params`
  const reload = useCallback(() => {
    projectCache(bridge).invalidate(method, params);
    setVersion((value) => value + 1);
  }, [bridge, method, key]);
  return { data, error, loading, reload };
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
