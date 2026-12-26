import type { FigureSizes } from "@kinquiria/formats";
import { useCallback, useEffect, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { mainManuscript } from "../../route";
import type { TextHost } from "../types";

export interface Journal {
  /** The main manuscript of the project; absent when it has none. */
  readonly manuscript?: string;
  /** The journal chosen for it, when its rules say something of figures. */
  readonly name?: string;
  readonly sizes?: FigureSizes;
}

/** What the journal of the manuscript asks of a figure; nothing while it is being read. */
export function useJournalSizes(host: TextHost): Journal | undefined {
  const [journal, setJournal] = useState<Journal>();
  const load = useCallback(async (): Promise<Journal> => {
    const manuscript = mainManuscript(await host.request("manuscript.list", {}));
    if (manuscript === undefined) return {};
    const { rules, chosenRules } = await host.request("submission.get", { path: manuscript });
    const chosen = rules.find(({ id }) => id === chosenRules);
    const { figureSizes: sizes } = chosen ?? {};
    return chosen === undefined || sizes === undefined || Object.keys(sizes).length === 0
      ? { manuscript }
      : { manuscript, name: chosen.name, sizes };
  }, [host]);
  const read = useCallback(() => {
    let live = true;
    load().then(
      (now) => live && setJournal(now),
      () => live && setJournal({}),
    );
    return () => {
      live = false;
    };
  }, [load]);
  useEffect(() => read(), [read]);
  useEvent("submission.changed", () => void read());
  return journal;
}
