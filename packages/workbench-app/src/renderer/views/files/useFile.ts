import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useBridge } from "../../bridge/bridge";
import { type DocumentState, DocumentStore } from "./documents";

/** The host's buffers, one per open tab, over the bridge. Lives as long as the Files view. */
export function useDocuments(): DocumentStore {
  const bridge = useBridge();
  return useMemo(() => new DocumentStore(bridge), [bridge]);
}

/**
 * One file through the host's buffer (`files.read2`): its handle, or why it could not be read. The answer is the buffer of
 * that path, so switching tabs never shows the previous file's content under the new tab and never loses an edit.
 */
export function useFile(store: DocumentStore, path: string | undefined): DocumentState {
  useSyncExternalStore(store.subscribe, store.snapshot);
  useEffect(() => {
    if (path !== undefined) void store.open(path);
  }, [store, path]);
  return path === undefined ? { document: undefined, error: undefined } : store.state(path);
}
