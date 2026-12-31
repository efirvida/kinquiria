import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

/** Of these files, those that the project still has. When it cannot be known, a file is taken as there. */
export const stillThere = (
  bridge: Pick<WorkbenchBridge, "request">,
  paths: readonly string[],
): Promise<ReadonlySet<string>> =>
  paths.length === 0
    ? Promise.resolve(new Set())
    : bridge.request("files.exists", { paths: [...paths] }).then(
        (found) => new Set(found.paths),
        () => new Set(paths),
      );
