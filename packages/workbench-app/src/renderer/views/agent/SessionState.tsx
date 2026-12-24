import { useLingui } from "@lingui/react/macro";
import { StatusLabel } from "../../ui/StatusLabel";
import type { RunState } from "./types";

/** The state of a tool call or a piece of work: an icon and words, never colour alone. */
export function RunStateLabel({ state }: { state: RunState }) {
  const { t } = useLingui();
  if (state === "running")
    return (
      <StatusLabel tone="agent" icon="refresh">
        {t`Running`}
      </StatusLabel>
    );
  return state === "done" ? (
    <StatusLabel tone="off" icon="check">
      {t`Done`}
    </StatusLabel>
  ) : (
    <StatusLabel tone="error" icon="x-circle">
      {t`Error`}
    </StatusLabel>
  );
}
