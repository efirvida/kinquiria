/** What follows a restart of the kernel (ADR-0064): nothing, a run of every cell, or no outputs. */
export type RestartThen = "restart" | "runAll" | "clearOutputs";

/** Whether the person ticked "Do not ask me again": the permissions list a restart, remembered everywhere. Pure. */
export const restartRemembered = (
  permissions: readonly { kind: string; scope: string }[],
): boolean => permissions.some((row) => row.kind === "restart" && row.scope === "everywhere");
