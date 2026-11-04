import { useCallback, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import type { Keeping } from "./keeping";

/**
 * What the shown notebook has kept as files and what it could (figures and tables), and the act of keeping one.
 * Outputs are kept by their place in the saved file, so an unsaved notebook cannot keep: it says so.
 */
export function useArtifacts(path: string | undefined, dirty: boolean) {
  const bridge = useBridge();
  const list = useRequest("notebook.artifacts", path === undefined ? null : { path });
  const { reload } = list;
  // A run that ends saves its outputs: the file changed and so did what could be kept.
  useEvent("notebook.changed", reload);
  useEvent("files.changed", reload);
  const [busy, setBusy] = useState<number>();
  const [problem, setProblem] = useState<string>();
  const [justKept, setJustKept] = useState<{ cellIndex: number; output: number; file: string }>();

  const keep = useCallback(
    async (cellIndex: number, output: number) => {
      if (path === undefined) return;
      setBusy(cellIndex * 10_000 + output);
      setProblem(undefined);
      setJustKept(undefined);
      try {
        const kept = await bridge.request("notebook.keepOutput", { path, cellIndex, output });
        setJustKept({ cellIndex, output, file: kept.artifact.file });
      } catch (error) {
        setProblem(messageOf(error));
      } finally {
        setBusy(undefined);
        reload();
      }
    },
    [bridge, path, reload],
  );

  const blocked = dirty
    ? "save the notebook first: an output is kept by its place in the saved file"
    : undefined;
  /** What one cell needs of it, by its place in the file. */
  const forCell = useCallback(
    (cellIndex: number): Keeping => ({
      kept: (list.data?.artifacts ?? []).filter((artifact) => artifact.cellIndex === cellIndex),
      candidates: (list.data?.candidates ?? []).filter((item) => item.cellIndex === cellIndex),
      blocked,
      keeping: busy === undefined ? undefined : busy % 10_000,
      justKept:
        justKept?.cellIndex === cellIndex
          ? { output: justKept.output, file: justKept.file }
          : undefined,
      onKeep: (output) => void keep(cellIndex, output),
    }),
    [list.data, blocked, busy, keep, justKept],
  );
  return { forCell, problem };
}
