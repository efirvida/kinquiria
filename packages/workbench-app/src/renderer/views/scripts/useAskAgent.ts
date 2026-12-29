import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { baseName } from "../../outputs/types";
import type { Draft } from "../agent/AskBox";
import type { DockTab } from "../analysis/Dock";
import type { Entry } from "./consoles";

/** What is asked of the agent from a script: its tab comes to the front, with the words begun. */
export function useAskAgent(path: string, onDockTab: (tab: DockTab) => void) {
  const { t } = useLingui();
  const [draft, setDraft] = useState<Draft>();
  const ask = (task: string | undefined) => {
    onDockTab("agent");
    setDraft({ text: task ?? "" });
  };
  const fix = (entry: Entry) => {
    const other = baseName(entry.path ?? path);
    ask(
      entry.kind === "typed"
        ? t`Fix the error of what I ran in the console.`
        : t`Fix the error of the last run of ${other}.`,
    );
  };
  return { draft, ask, fix };
}
