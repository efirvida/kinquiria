import { citedIn } from "@kinquiria/formats";
import { useEffect, useState } from "react";
import type { HostApi } from "../types";
import { authorOf } from "./citations";
import { sourceOf } from "./Details";

/** What is read in place of the keys of the sources, while a comparison is on screen: "Okonkwo et al., 2019". */
export function useCitedNames(host: HostApi, text: string | undefined) {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const keys = text === undefined ? "" : citedIn(text).join(",");
  useEffect(() => {
    if (keys === "") return;
    let left = false;
    void Promise.all(
      keys.split(",").map(async (key): Promise<[string, string]> => {
        const row = await sourceOf(host, key).catch(() => null);
        return [key, (row && [authorOf(row), row.year].filter(Boolean).join(", ")) || key];
      }),
    ).then((found) => left || setNames(new Map(found)));
    return () => {
      left = true;
    };
  }, [host, keys]);
  return names;
}
