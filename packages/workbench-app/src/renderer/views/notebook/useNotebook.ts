import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  messageOf,
  type Request,
  refusalOf,
  useBridge,
  useEvent,
  useRequest,
} from "../../bridge/bridge";
import { blankCell, draftOf, idsAllowed, newId, outputsOf, withOutputs, withText } from "./cells";
import type { KernelInfo, NbOutput, Notebook, NotebookFile, Row } from "./types";

/** What the view and the runs use of an open notebook. */
export interface NotebookDoc {
  files: Request<readonly NotebookFile[]>;
  path: string | undefined;
  select(path: string): void;
  notebook: Notebook | undefined;
  kernel: KernelInfo | undefined;
  rows: readonly Row[];
  dirty: boolean;
  saving: boolean;
  save(overwrite?: string): Promise<void>;
  conflict: { revision: string } | undefined;
  failure: string | undefined;
  reload(): Promise<void> | undefined;
  setText(key: string, text: string): void;
  clearOutput(key: string): void;
  /** Add a cell after `after` (at the end without one); returns the new cell's key. */
  add(kind: "code" | "markdown", after?: string): string | undefined;
  remove(key: string): void;
  move(key: string, by: -1 | 1): void;
  /** A run's output arrives: the first one replaces what the cell held, the rest follow it. */
  appendOutput(cellId: string, output: NbOutput, first: boolean): void;
  /** A run that ended having printed nothing leaves the cell with no output, as a kernel would. */
  settleEmpty(cellId: string): void;
}

/** What the file holds on disk right now, as far as this view knows. */
interface Disk {
  path: string;
  revision: string;
  notebook: Notebook;
  kernel: KernelInfo;
}

/**
 * One open notebook: its cells as read, the person's cells (edited, added, moved, cleared,
 * deleted, and holding the outputs of runs), saving with the base revision, and the outside
 * changes the server announces. Nothing reaches the file except through `save`, and the person's
 * cells are never replaced except by a read they asked for or a change that found them with
 * nothing unsaved.
 */
export function useNotebook(): NotebookDoc {
  const bridge = useBridge();
  const files = useRequest("notebook.list", {});
  const [path, setPath] = useState<string>();
  const [disk, setDisk] = useState<Disk>();
  const [rows, setRows] = useState<Row[]>([]);
  const [conflict, setConflict] = useState<{ revision: string }>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const busy = useRef(false);
  const wanted = useRef<string>(undefined);
  const revision = useRef<string>(undefined);
  const counter = useRef(0);
  const nextKey = useCallback(() => `c${++counter.current}`, []);

  const listed = files.data;
  useEffect(() => {
    if (path === undefined && listed !== undefined)
      setPath((listed.find((file) => file.problem === undefined) ?? listed[0])?.path);
  }, [path, listed]);

  const load = useCallback(
    async (target: string) => {
      wanted.current = target;
      try {
        const read = await bridge.request("notebook.read", { path: target });
        if (wanted.current !== target) return;
        revision.current = read.revision;
        setDisk({
          path: target,
          revision: read.revision,
          notebook: read.notebook,
          kernel: read.kernel,
        });
        setRows(read.notebook.cells.map((cell) => ({ key: nextKey(), cell, ran: false })));
        setConflict(undefined);
        setFailure(undefined);
      } catch (error) {
        if (wanted.current === target) setFailure(messageOf(error));
      }
    },
    [bridge, nextKey],
  );

  useEffect(() => {
    if (path !== undefined) void load(path);
  }, [path, load]);

  const dirty = useMemo(
    () =>
      disk !== undefined &&
      JSON.stringify(draftOf(disk.notebook, rows)) !== JSON.stringify(disk.notebook),
    [disk, rows],
  );

  const save = useCallback(
    async (overwrite?: string) => {
      if (!disk || busy.current) return;
      const sent = draftOf(disk.notebook, rows);
      busy.current = true;
      setSaving(true);
      try {
        const saved = await bridge.request("notebook.save", {
          path: disk.path,
          notebook: sent,
          baseRevision: overwrite ?? disk.revision,
        });
        // Known at once: the change event of this very save must not look like someone else's.
        revision.current = saved.revision;
        setDisk((current) => current && { ...current, revision: saved.revision, notebook: sent });
        setRows((current) => current.map((row) => ({ ...row, ran: false })));
        setConflict(undefined);
        setFailure(undefined);
      } catch (error) {
        const refusal = refusalOf(error);
        if (refusal.code === "conflict" && refusal.revision !== undefined)
          setConflict({ revision: refusal.revision });
        else setFailure(messageOf(error));
      } finally {
        busy.current = false;
        setSaving(false);
      }
    },
    [bridge, disk, rows],
  );

  const { reload: reloadFiles } = files;
  useEvent("notebook.changed", ({ path: changed, revision: announced }) => {
    reloadFiles();
    if (!disk || changed !== disk.path || busy.current || announced === revision.current) return;
    if (dirty) setConflict({ revision: announced });
    else void load(changed);
  });

  const edit = (key: string, change: (cell: Row["cell"]) => Row["cell"]) =>
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, cell: change(row.cell) } : row)),
    );

  return {
    files,
    path,
    select: setPath,
    notebook: disk?.notebook,
    kernel: disk?.kernel,
    rows,
    dirty,
    saving,
    save,
    conflict,
    failure,
    reload: () => (path === undefined ? undefined : load(path)),
    setText: (key: string, text: string) => edit(key, (cell) => withText(cell, text)),
    clearOutput: (key: string) => edit(key, (cell) => withOutputs(cell, [])),
    add(kind: "code" | "markdown", after?: string): string | undefined {
      if (!disk) return undefined;
      const taken = new Set(rows.map((row) => row.cell.id).filter((id) => id !== undefined));
      const cell = blankCell(kind, idsAllowed(disk.notebook) ? newId(taken) : undefined);
      const row: Row = { key: nextKey(), cell, ran: false };
      setRows((current) => {
        const at = current.findIndex((candidate) => candidate.key === after);
        return at < 0
          ? [...current, row]
          : [...current.slice(0, at + 1), row, ...current.slice(at + 1)];
      });
      return row.key;
    },
    remove: (key: string) => setRows((current) => current.filter((row) => row.key !== key)),
    move: (key: string, by: -1 | 1) =>
      setRows((current) => {
        const at = current.findIndex((row) => row.key === key);
        const to = at + by;
        if (at < 0 || to < 0 || to >= current.length) return current;
        const next = [...current];
        const [row] = next.splice(at, 1);
        if (row) next.splice(to, 0, row);
        return next;
      }),
    appendOutput: (cellId: string, output: NbOutput, first: boolean) =>
      setRows((current) =>
        current.map((row) =>
          row.cell.id === cellId && row.cell.cell_type === "code"
            ? {
                ...row,
                ran: true,
                cell: withOutputs(row.cell, first ? [output] : [...outputsOf(row.cell), output]),
              }
            : row,
        ),
      ),
    settleEmpty: (cellId: string) =>
      setRows((current) =>
        current.map((row) =>
          row.cell.id === cellId && outputsOf(row.cell).length > 0
            ? { ...row, ran: true, cell: withOutputs(row.cell, []) }
            : row,
        ),
      ),
  };
}
