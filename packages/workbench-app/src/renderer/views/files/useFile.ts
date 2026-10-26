import { useCallback, useEffect, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import type { Content } from "./types";

/**
 * One file read through `files.read`. The answer is tagged with its path, so that switching tabs
 * never shows the previous file's content under the new tab.
 */
export function useFile(path: string | undefined) {
  const bridge = useBridge();
  const [loaded, setLoaded] = useState<{ path: string; content: Content }>();
  const [failed, setFailed] = useState<{ path: string; message: string }>();
  const [version, setVersion] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the reload trigger
  useEffect(() => {
    if (path === undefined) return;
    let current = true;
    bridge.request("files.read", { path }).then(
      (content) => {
        if (!current) return;
        setLoaded({ path, content });
        setFailed(undefined);
      },
      (failure: unknown) => {
        if (current) setFailed({ path, message: messageOf(failure) });
      },
    );
    return () => {
      current = false;
    };
  }, [bridge, path, version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return {
    content: loaded !== undefined && loaded.path === path ? loaded.content : undefined,
    error: failed !== undefined && failed.path === path ? failed.message : undefined,
    reload,
  };
}
