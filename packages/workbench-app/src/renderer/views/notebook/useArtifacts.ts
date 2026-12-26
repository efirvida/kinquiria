import { useCallback, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import type { Keeping } from "../../outputs/keeping";

/**
 * What the shown notebook has kept as files and what it could (figures and tables), and the act of keeping one.
 * `saved` writes the notebook when it holds something unsaved, and says whether the file holds what is shown.
 */
export function useArtifacts(path: string | undefined, saved: () => Promise<boolean>) {
  const bridge = useBridge();
  const list = useRequest("notebook.artifacts", path === undefined ? null : { path });
  const { reload } = list;
  // A run that ends saves its outputs: the file changed and so did what could be kept.
  useEvent("notebook.changed", reload);
  useEvent("files.changed", reload);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  /** Keeps an output, unless what is there is kept already; the kept file's name, or nothing when it could not be. */
  const keep = useCallback(
    async (cellIndex: number, output: number): Promise<string | undefined> => {
      if (path === undefined) return undefined;
      setBusy(true);
      setProblem(undefined);
      try {
        // An output is kept from the saved file, by its place in it: what is not saved is saved first.
        if (!(await saved())) return undefined;
        const now = await bridge.request("notebook.artifacts", { path });
        const here = (item: { cellIndex: number; output: number }) =>
          item.cellIndex === cellIndex && item.output === output;
        if (!now.candidates.some(here)) return now.artifacts.find(here)?.name;
        return (await bridge.request("notebook.keepOutput", { path, cellIndex, output })).artifact
          .name;
      } catch (error) {
        setProblem(messageOf(error));
        return undefined;
      } finally {
        setBusy(false);
        reload();
      }
    },
    [bridge, path, reload, saved],
  );

  /** What one cell needs of it, by its place in the file. */
  const forCell = useCallback(
    (cellIndex: number): Keeping => ({
      kept: (list.data?.artifacts ?? []).filter((artifact) => artifact.cellIndex === cellIndex),
      candidates: (list.data?.candidates ?? []).filter((item) => item.cellIndex === cellIndex),
      busy,
      onKeep: (output) => void keep(cellIndex, output),
    }),
    [list.data, busy, keep],
  );
  return { forCell, keep, problem };
}
