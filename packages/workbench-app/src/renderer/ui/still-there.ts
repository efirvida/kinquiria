import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

/** Of these files, those that the project still has. When it cannot be known, a file is taken as there. */
export async function stillThere(
  bridge: WorkbenchBridge,
  paths: readonly string[],
): Promise<ReadonlySet<string>> {
  const there = await Promise.all(
    paths.map((path) =>
      bridge.request("files.find", { query: path, limit: 20 }).then(
        ({ files, truncated }) => truncated || files.some((file) => file.path === path),
        () => true,
      ),
    ),
  );
  return new Set(paths.filter((_, at) => there[at]));
}
