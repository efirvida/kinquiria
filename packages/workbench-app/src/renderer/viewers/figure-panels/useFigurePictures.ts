import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { messageOf } from "../../bridge/refusal";
import type { TextHost } from "../types";

export type PanelLook = Methods["figures.panel"]["result"];
/** A picture of the figure as it is now, or why it cannot be shown. */
export type Loaded = PanelLook | { readonly failure: string };

/** The pictures a figure names, each read once and again when its file changes. One that is not there yet is being read. */
export function useFigurePictures(
  host: TextHost,
  paths: readonly string[],
): ReadonlyMap<string, Loaded> {
  const [pictures, setPictures] = useState<ReadonlyMap<string, Loaded>>(new Map());
  const asked = useRef(new Map<string, number>());
  const read = useCallback(
    (path: string) => {
      const turn = (asked.current.get(path) ?? 0) + 1;
      asked.current.set(path, turn);
      const put = (loaded: Loaded) => {
        // Only the last answer counts.
        if (asked.current.get(path) === turn) setPictures((all) => new Map(all).set(path, loaded));
      };
      host
        .request("figures.panel", { path })
        .then(put, (error: unknown) => put({ failure: messageOf(error) }));
    },
    [host],
  );
  const key = JSON.stringify([...new Set(paths)].sort());
  useEffect(() => {
    for (const path of JSON.parse(key) as string[]) if (!asked.current.has(path)) read(path);
  }, [key, read]);
  useEvent("files.changed", ({ paths: changed }) => {
    for (const path of changed) if (asked.current.has(path)) read(path);
  });
  return pictures;
}
