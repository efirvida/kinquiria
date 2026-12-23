import { msg } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";
import type { MenuRow } from "../../ui/Menu";

/** "Ask the agent": the tasks that fit what the menu is about, and the way to write another. */
export const askRow = (
  tasks: readonly string[],
  ask: (task: string | undefined) => void,
): MenuRow => ({
  label: i18n._(msg`Ask the agent`),
  icon: "sparkle",
  agent: true,
  sub: [
    ...tasks.map((task) => ({ label: task, run: () => ask(task) })),
    { label: i18n._(msg`Something else…`), run: () => ask(undefined) },
  ],
});
