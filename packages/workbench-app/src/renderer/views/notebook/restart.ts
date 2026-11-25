/**
 * The restart question (ADR-0064): `0 0`, the toolbar's Restart and run all, and Restart and clear outputs ask the same thing in the
 * same dialog, each with its own words (JupyterLab's own). Pure.
 */
export type RestartThen = "restart" | "runAll" | "clearOutputs";

export interface RestartWords {
  readonly title: string;
  readonly note: string;
  readonly confirm: string;
}

const WHAT: Record<RestartThen, { title: string; middle: string; confirm: string }> = {
  restart: { title: "Restart the kernel?", middle: "", confirm: "Restart" },
  runAll: {
    title: "Restart the kernel and run all cells?",
    middle: " and run all cells",
    confirm: "Restart and run all",
  },
  clearOutputs: {
    title: "Restart the kernel and clear all outputs?",
    middle: " and clear all outputs",
    confirm: "Restart and clear outputs",
  },
};

export function restartAsk(then: RestartThen, notebook: string): RestartWords {
  const what = WHAT[then];
  return {
    title: what.title,
    note: `Restart the kernel of ${notebook}${what.middle}? All variables will be lost.`,
    confirm: what.confirm,
  };
}

/** Whether the person ticked "Do not ask me again": the permissions list a restart, remembered everywhere. */
export const restartRemembered = (
  permissions: readonly { kind: string; scope: string }[],
): boolean => permissions.some((row) => row.kind === "restart" && row.scope === "everywhere");
