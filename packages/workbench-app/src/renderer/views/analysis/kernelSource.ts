import { useEvent, useRequest } from "../../bridge/bridge";

/** Whose kernel it is: a notebook has its own, and scripts run in a console (ADR-0073 decision 4). */
export type KernelSource = { readonly path: string } | { readonly console: string };

/** The names a kernel holds now; nothing is asked without a source. */
export function useVariables(source: KernelSource | undefined) {
  const notebook = useRequest(
    "notebook.variables",
    source !== undefined && "path" in source ? source : null,
  );
  const console = useRequest(
    "console.variables",
    source !== undefined && "console" in source ? source : null,
  );
  return source !== undefined && "console" in source ? console : notebook;
}

/** One of those names, looked at. */
export function useVariable(source: KernelSource, name: string) {
  const notebook = useRequest("notebook.variable", "path" in source ? { ...source, name } : null);
  const console = useRequest("console.variable", "console" in source ? { ...source, name } : null);
  return "console" in source ? console : notebook;
}

/** A run that ended, a restart or a stop, of any kernel of the place: what it holds has changed. */
export function useKernelChanges(changed: () => void): void {
  useEvent("notebook.run.done", changed);
  useEvent("notebook.changed", changed);
  useEvent("notebook.kernel", changed);
  useEvent("console.kernel", changed);
  useEvent("console.entry", ({ entry }) => {
    if (entry.status !== "running") changed();
  });
}
