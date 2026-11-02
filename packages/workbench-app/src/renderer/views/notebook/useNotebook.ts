import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  messageOf,
  type Request,
  refusalOf,
  useBridge,
  useEvent,
  useRequest,
} from "../../bridge/bridge";
import {
  blankCell,
  draftOf,
  idsAllowed,
  newId,
  outputsOf,
  sameCells,
  withOutputs,
  withText,
} from "./cells";
import {
  type CellRef,
  type KernelInfo,
  type NbOutput,
  type Notebook,
  type NotebookFile,
  type Row,
  refersTo,
} from "./types";
import type { SavedCell } from "./useRuns";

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
  /** Writes the notebook as shown; whether it was written (a conflict or a failure shows and says no). */
  save(overwrite?: string): Promise<boolean>;
  /** A run's save (ADR-0051): nothing is written when nothing is unsaved; the row's place in the saved file, or nothing when the save did not happen. */
  saveForRun(key: string): Promise<SavedCell | undefined>;
  conflict: { revision: string } | undefined;
  failure: string | undefined;
  reload(): Promise<void>;
  setText(key: string, text: string): void;
  clearOutput(key: string): void;
  /** Add a cell after `after` (at the end without one); returns the new cell's key. */
  add(kind: "code" | "markdown", after?: string): string | undefined;
  remove(key: string): void;
  move(key: string, by: -1 | 1): void;
  /** A run ended: save the notebook again with its new outputs (ADR-0051, decision 4). */
  saveOutputs(): void;
  /** A run's output arrives: the first one replaces what the cell held, the rest follow it. */
  appendOutput(ref: CellRef, output: NbOutput, first: boolean): void;
  /** A run that ended having printed nothing leaves the cell with no output, as a kernel would. */
  settleEmpty(ref: CellRef): void;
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
  // What saves read: the latest cells and file, whether or not React has drawn them yet, so that two
  // runs ending together each save what the other left and neither saves a stale copy.
  const rowsRef = useRef<Row[]>([]);
  const diskRef = useRef<Disk>(undefined);
  const conflicting = useRef(false);
  const again = useRef(false);
  const inflight = useRef<Promise<void>>(Promise.resolve());
  const putRows = useCallback((next: Row[] | ((current: Row[]) => Row[])) => {
    rowsRef.current = typeof next === "function" ? next(rowsRef.current) : next;
    setRows(rowsRef.current);
  }, []);
  const putDisk = useCallback(
    (next: Disk | undefined | ((current: Disk | undefined) => Disk | undefined)) => {
      diskRef.current = typeof next === "function" ? next(diskRef.current) : next;
      setDisk(diskRef.current);
    },
    [],
  );
  const putConflict = useCallback((next: { revision: string } | undefined) => {
    conflicting.current = next !== undefined;
    setConflict(next);
  }, []);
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
        putDisk({
          path: target,
          revision: read.revision,
          notebook: read.notebook,
          kernel: read.kernel,
        });
        putRows(read.notebook.cells.map((cell) => ({ key: nextKey(), cell, ran: false })));
        putConflict(undefined);
        setFailure(undefined);
      } catch (error) {
        if (wanted.current === target) setFailure(messageOf(error));
      }
    },
    [bridge, nextKey, putDisk, putRows, putConflict],
  );

  useEffect(() => {
    if (path !== undefined) void load(path);
  }, [path, load]);

  /** Another notebook: nothing of the previous one stays to be shown, saved or compared under the new path. */
  const select = useCallback(
    (target: string) => {
      if (wanted.current === target) return;
      wanted.current = target;
      revision.current = undefined;
      putDisk(undefined);
      putRows([]);
      putConflict(undefined);
      setFailure(undefined);
      setPath(target);
    },
    [putDisk, putRows, putConflict],
  );

  const dirty = useMemo(
    () => disk !== undefined && !sameCells(rows, disk.notebook.cells),
    [disk, rows],
  );

  const save = useCallback(
    async (overwrite?: string): Promise<boolean> => {
      const current = diskRef.current;
      if (!current || busy.current) return false;
      const rows = rowsRef.current;
      const sent = draftOf(current.notebook, rows);
      const sentCells = new Map(rows.map((row) => [row.key, row.cell]));
      const sentTo = current.path;
      let done: () => void = () => undefined;
      inflight.current = new Promise<void>((resolve) => {
        done = resolve;
      });
      busy.current = true;
      setSaving(true);
      try {
        const saved = await bridge.request("notebook.save", {
          path: sentTo,
          notebook: sent,
          // Our own previous save moved the base: it is the revision the file has now.
          baseRevision: overwrite ?? current.revision,
        });
        // Known at once: the change event of this very save must not look like someone else's.
        revision.current = saved.revision;
        // Only what was sent is saved: an output that arrived during the wait is still to be kept.
        putDisk((now) =>
          now?.path === sentTo ? { ...now, revision: saved.revision, notebook: sent } : now,
        );
        putRows((now) =>
          now.map((row) => (sentCells.get(row.key) === row.cell ? { ...row, ran: false } : row)),
        );
        putConflict(undefined);
        setFailure(undefined);
        return true;
      } catch (error) {
        const refusal = refusalOf(error);
        if (refusal.code === "conflict" && refusal.revision !== undefined)
          putConflict({ revision: refusal.revision });
        else setFailure(messageOf(error));
        return false;
      } finally {
        busy.current = false;
        setSaving(false);
        done();
        // A run ended while this save was out: its outputs were not in it.
        if (again.current) {
          again.current = false;
          saveOutputs.current();
        }
      }
    },
    [bridge, putDisk, putRows, putConflict],
  );

  /** A run ended (ADR-0051): its new outputs are saved, unless there is a conflict to resolve first. */
  const saveOutputs = useRef(() => {});
  saveOutputs.current = () => {
    const current = diskRef.current;
    if (!current || conflicting.current || sameCells(rowsRef.current, current.notebook.cells))
      return;
    if (busy.current) again.current = true;
    else void save();
  };
  const requestSave = useCallback(() => saveOutputs.current(), []);

  const saveForRun = async (key: string): Promise<SavedCell | undefined> => {
    while (busy.current) await inflight.current;
    const current = diskRef.current;
    const index = rowsRef.current.findIndex((row) => row.key === key);
    const cell = rowsRef.current[index]?.cell;
    if (!current || cell === undefined) return undefined;
    if (!sameCells(rowsRef.current, current.notebook.cells) && !(await save())) return undefined;
    return { index, id: cell.id };
  };

  const { reload: reloadFiles } = files;
  useEvent("notebook.changed", ({ path: changed, revision: announced }) => {
    reloadFiles();
    if (!disk || changed !== disk.path || busy.current || announced === revision.current) return;
    if (dirty) putConflict({ revision: announced });
    else void load(changed);
  });

  const edit = useCallback(
    (key: string, change: (cell: Row["cell"]) => Row["cell"]) =>
      putRows((current) =>
        current.map((row) => (row.key === key ? { ...row, cell: change(row.cell) } : row)),
      ),
    [putRows],
  );
  const setText = useCallback(
    (key: string, text: string) => edit(key, (cell) => withText(cell, text)),
    [edit],
  );
  const clearOutput = useCallback(
    (key: string) => edit(key, (cell) => withOutputs(cell, [])),
    [edit],
  );
  const remove = useCallback(
    (key: string) => putRows((current) => current.filter((row) => row.key !== key)),
    [putRows],
  );
  const move = useCallback(
    (key: string, by: -1 | 1) =>
      putRows((current) => {
        const at = current.findIndex((row) => row.key === key);
        const to = at + by;
        if (at < 0 || to < 0 || to >= current.length) return current;
        const next = [...current];
        const [row] = next.splice(at, 1);
        if (row) next.splice(to, 0, row);
        return next;
      }),
    [putRows],
  );
  const appendOutput = useCallback(
    (ref: CellRef, output: NbOutput, first: boolean) =>
      putRows((current) =>
        current.map((row) =>
          refersTo(ref, row) && row.cell.cell_type === "code"
            ? {
                ...row,
                ran: true,
                cell: withOutputs(row.cell, first ? [output] : [...outputsOf(row.cell), output]),
              }
            : row,
        ),
      ),
    [putRows],
  );
  const settleEmpty = useCallback(
    (ref: CellRef) =>
      putRows((current) =>
        current.map((row) =>
          refersTo(ref, row) && outputsOf(row.cell).length > 0
            ? { ...row, ran: true, cell: withOutputs(row.cell, []) }
            : row,
        ),
      ),
    [putRows],
  );

  return {
    files,
    path,
    select,
    notebook: disk?.notebook,
    kernel: disk?.kernel,
    rows,
    dirty,
    saving,
    save,
    saveForRun,
    saveOutputs: requestSave,
    conflict,
    failure,
    reload: async () => {
      if (path !== undefined) await load(path);
    },
    setText,
    clearOutput,
    add(kind: "code" | "markdown", after?: string): string | undefined {
      if (!disk) return undefined;
      const taken = new Set(rows.map((row) => row.cell.id).filter((id) => id !== undefined));
      const cell = blankCell(kind, idsAllowed(disk.notebook) ? newId(taken) : undefined);
      const row: Row = { key: nextKey(), cell, ran: false };
      putRows((current) => {
        const at = current.findIndex((candidate) => candidate.key === after);
        return at < 0
          ? [...current, row]
          : [...current.slice(0, at + 1), row, ...current.slice(at + 1)];
      });
      return row.key;
    },
    remove,
    move,
    appendOutput,
    settleEmpty,
  };
}
