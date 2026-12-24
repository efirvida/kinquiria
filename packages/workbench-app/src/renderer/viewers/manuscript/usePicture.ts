import { useEffect, useState } from "react";
import type { HostApi } from "../types";

/** The picture in a file of the project, as an address an `<img>` takes; nothing while it is read, or for no `path`. */
export function usePicture(host: HostApi, path: string | undefined): string | undefined {
  const [held, setHeld] = useState<{ path: string; url: string }>();
  useEffect(() => {
    if (path === undefined) return;
    let live = true;
    host.request("files.read", { path }).then(
      (read) => live && read.kind === "image" && setHeld({ path, url: read.dataUrl }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [host, path]);
  return held !== undefined && held.path === path ? held.url : undefined;
}
