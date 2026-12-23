// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.

import { messageOf, refusalOf } from "../../bridge/refusal.ts";
import {
  type Done,
  type Env,
  type Op,
  type Sel,
  single,
  // @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
} from "./cellops.ts";
import {
  blankCell,
  draftOf,
  idsAllowed,
  newId,
  outputsOf,
  sameCells,
  textOf,
  withOutputs,
  withText,
  // @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
} from "./cells.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { hiding, withHeadingCollapsed, withOutputsHidden } from "./collapse.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { History } from "./history.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { placeOutput } from "./outputflow.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { type RunRecord, withRun } from "./runrecord.ts";
import {
  type CellRef,
  type KernelInfo,
  type NbOutput,
  type Notebook,
  type Row,
  refersTo,
  // @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
} from "./types.ts";

/** Where a cell is in the file that was just saved: its place, and its id if it has one. */
export interface SavedCell {
  index: number;
  id: string | undefined;
  /** The text that was saved, the one that runs. */
  text: string;
}

/** What a document asks of the server. */
export interface DocIO {
  read(path: string): Promise<{ revision: string; notebook: Notebook; kernel: KernelInfo }>;
  save(path: string, notebook: Notebook, baseRevision: string): Promise<{ revision: string }>;
}

/** What the file holds on disk right now, as far as this view knows. */
export interface Disk {
  revision: string;
  notebook: Notebook;
  kernel: KernelInfo;
}

/** One open notebook as the view draws it. A new object whenever anything in it changes. */
export interface DocState {
  readonly path: string;
  readonly disk: Disk | undefined;
  readonly rows: readonly Row[];
  readonly conflict: { revision: string } | undefined;
  readonly saving: boolean;
  readonly failure: string | undefined;
  /** The person's cells differ from the file's. */
  readonly dirty: boolean;
}

/** A row's key is unique across notebooks, so a view that keeps a row by key never takes another notebook's row for it. */
let keys = 0;

/**
 * One open notebook: its cells as read, the person's cells (edited, added, moved, cleared,
 * deleted, and holding the outputs of runs), saving with the base revision, and the outside
 * changes the server announces. Nothing reaches the file except through `save`, and the person's
 * cells are never replaced except by a read they asked for or a change that found them with
 * nothing unsaved. It is also what a run of this notebook writes into, whichever notebook is shown.
 */
export class OpenDoc {
  state: DocState;
  private closed = false;
  private rows: Row[] = [];
  private disk: Disk | undefined;
  private conflict: { revision: string } | undefined;
  private saving = false;
  private failure: string | undefined;
  // What saves read is the latest cells and file, so that two runs ending together each save what the
  // other left and neither saves a stale copy.
  private busy = false;
  private again = false;
  private inflight: Promise<void> = Promise.resolve();
  private revision: string | undefined;
  private reads = 0;
  private kernelReads = 0;
  // Undo and redo of cell operations (Z, Shift+Z); a read of the file starts them over.
  private readonly history = new History();

  readonly path: string;
  private readonly io: DocIO;
  private readonly notify: () => void;

  constructor(path: string, io: DocIO, notify: () => void) {
    this.path = path;
    this.io = io;
    this.notify = notify;
    this.state = this.build();
  }

  private build(): DocState {
    return {
      path: this.path,
      disk: this.disk,
      rows: this.rows,
      conflict: this.conflict,
      saving: this.saving,
      failure: this.failure,
      dirty: this.disk !== undefined && !sameCells(this.rows, this.disk.notebook.cells),
    };
  }

  private publish(): void {
    if (this.closed) return;
    this.state = this.build();
    this.notify();
  }

  /** The tab is closed: nothing that arrives later is kept or shown. */
  dispose(): void {
    this.closed = true;
    this.reads++;
  }

  private nextKey(): string {
    return `c${++keys}`;
  }

  /** Reads the file again and shows it, replacing the person's cells. */
  async load(): Promise<void> {
    const read = ++this.reads;
    try {
      const got = await this.io.read(this.path);
      if (this.closed || read !== this.reads) return;
      this.revision = got.revision;
      this.disk = { revision: got.revision, notebook: got.notebook, kernel: got.kernel };
      this.rows = got.notebook.cells.map((cell) => ({ key: this.nextKey(), cell, ran: false }));
      this.conflict = undefined;
      this.failure = undefined;
      this.history.clear();
      this.publish();
    } catch (error) {
      if (this.closed || read !== this.reads) return;
      this.failure = messageOf(error);
      this.publish();
    }
  }

  /**
   * Reads what the kernel is now (an environment was created or chosen) without touching the cells: the
   * person's edits, the outputs of runs and the revision stay as they are.
   */
  async refreshKernel(): Promise<void> {
    const disk = this.disk;
    if (!disk) return;
    // Reads can come back in another order than they went: only the latest one is shown.
    const asked = ++this.kernelReads;
    try {
      const got = await this.io.read(this.path);
      if (this.closed || this.disk === undefined || asked !== this.kernelReads) return;
      this.disk = { ...this.disk, kernel: got.kernel };
      this.publish();
    } catch {
      /* the next read says what is wrong */
    }
  }

  /** The server announces the file changed: shown if nothing here is unsaved, else a conflict to resolve. */
  changed(announced: string): void {
    if (!this.disk || this.busy || announced === this.revision) return;
    if (this.state.dirty) {
      this.conflict = { revision: announced };
      this.publish();
    } else void this.load();
  }

  /** Writes the notebook as shown; whether it was written (a conflict or a failure shows and says no). */
  async save(overwrite?: string): Promise<boolean> {
    const current = this.disk;
    if (!current || this.busy) return false;
    const rows = this.rows;
    const sent = draftOf(current.notebook, rows);
    const sentCells = new Map(rows.map((row) => [row.key, row.cell]));
    let done: () => void = () => undefined;
    this.inflight = new Promise<void>((resolve) => {
      done = resolve;
    });
    this.busy = true;
    this.saving = true;
    this.publish();
    try {
      const saved = await this.io.save(this.path, sent, overwrite ?? current.revision);
      // Known at once: the change event of this very save must not look like someone else's.
      this.revision = saved.revision;
      // Only what was sent is saved: an output that arrived during the wait is still to be kept.
      if (this.disk) this.disk = { ...this.disk, revision: saved.revision, notebook: sent };
      this.rows = this.rows.map((row) =>
        sentCells.get(row.key) === row.cell ? { ...row, ran: false } : row,
      );
      this.conflict = undefined;
      this.failure = undefined;
      return true;
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal.code === "conflict" && refusal.revision !== undefined)
        this.conflict = { revision: refusal.revision };
      else this.failure = messageOf(error);
      return false;
    } finally {
      this.busy = false;
      this.saving = false;
      this.publish();
      done();
      // A run ended while this save was out: its outputs were not in it.
      if (this.again) {
        this.again = false;
        this.saveOutputs();
      }
    }
  }

  /** A run ended (ADR-0051): its new outputs are saved, unless there is a conflict to resolve first. */
  saveOutputs(): void {
    const current = this.disk;
    if (!current || this.conflict !== undefined || sameCells(this.rows, current.notebook.cells))
      return;
    if (this.busy) this.again = true;
    else void this.save();
  }

  /** A run's save: nothing is written when nothing is unsaved; the row's place in the saved file, or nothing when the save did not happen. */
  async saveForRun(key: string): Promise<SavedCell | undefined> {
    while (this.busy) await this.inflight;
    const current = this.disk;
    const index = this.rows.findIndex((row) => row.key === key);
    const cell = this.rows[index]?.cell;
    if (!current || cell === undefined) return undefined;
    if (!sameCells(this.rows, current.notebook.cells) && !(await this.save())) return undefined;
    return { index, id: cell.id, text: textOf(cell) };
  }

  private put(next: Row[] | ((current: Row[]) => Row[])): void {
    this.rows = typeof next === "function" ? next(this.rows) : next;
    this.publish();
  }

  private edit(key: string, change: (cell: Row["cell"]) => Row["cell"]): void {
    this.put((current) =>
      current.map((row) => (row.key === key ? { ...row, cell: change(row.cell) } : row)),
    );
  }

  setText(key: string, text: string): void {
    this.edit(key, (cell) => withText(cell, text));
  }

  clearOutput(key: string): void {
    this.edit(key, (cell) => withOutputs(cell, []));
  }

  /** The tools a cell operation needs to make cells: a key for the view, and an id when the file has ids. */
  private env(): Env {
    const taken = new Set(this.rows.map((row) => row.cell.id).filter((id) => id !== undefined));
    const allowed = this.disk !== undefined && idsAllowed(this.disk.notebook);
    return {
      key: () => this.nextKey(),
      id: () => {
        if (!allowed) return undefined;
        const id = newId(taken);
        taken.add(id);
        return id;
      },
    };
  }

  /** Puts new cells in place as one operation that Z undoes; marks the notebook changed like an edit does. */
  private structure(next: Row[], selBefore?: Sel, selAfter?: Sel): void {
    const before = this.rows;
    this.rows = next;
    this.history.record({ before, after: next, selBefore, selAfter });
    this.publish();
  }

  /**
   * Runs a cell operation of the keyboard model on the selection. Answers where the selection goes, or
   * nothing when the operation had nothing to do.
   */
  perform(op: Op, sel: Sel): Done | undefined {
    const done = op(this.rows, sel, this.env());
    if (done === undefined || done.rows === this.rows) return undefined;
    this.structure(done.rows, sel, done.sel);
    return done;
  }

  /**
   * A cell that is hidden has the focus (a cell was added in a collapsed section): the headings that hide it open, as JupyterLab
   * does for the active cell. Not an undo step: the person did not ask for it.
   */
  reveal(key: string): void {
    let rows = this.rows;
    for (let guard = 0; guard < rows.length; guard++) {
      const owner = hiding(rows).get(key);
      if (owner === undefined) break;
      rows = rows.map((one) =>
        one.key === owner ? { ...one, cell: withHeadingCollapsed(one.cell, false) } : one,
      );
    }
    if (rows !== this.rows) this.put(rows);
  }

  /** Z: the last cell operation is taken back, with the cell as it was (id, outputs, run record). */
  undo(): { sel: Sel | undefined } | undefined {
    const back = this.history.undo(this.rows);
    if (back === undefined) return undefined;
    this.put(back.rows);
    return { sel: back.sel };
  }

  /** Shift+Z. */
  redo(): { sel: Sel | undefined } | undefined {
    const again = this.history.redo(this.rows);
    if (again === undefined) return undefined;
    this.put(again.rows);
    return { sel: again.sel };
  }

  remove(key: string): void {
    const at = this.rows.findIndex((row) => row.key === key);
    if (at < 0) return;
    const next = this.rows.filter((row) => row.key !== key);
    const taken = next[at] ?? next[at - 1];
    this.structure(next, single(key), taken === undefined ? undefined : single(taken.key));
  }

  move(key: string, by: -1 | 1): void {
    const current = this.rows;
    const at = current.findIndex((row) => row.key === key);
    const to = at + by;
    if (at < 0 || to < 0 || to >= current.length) return;
    const next = [...current];
    const [row] = next.splice(at, 1);
    if (row) next.splice(to, 0, row);
    this.structure(next, single(key), single(key));
  }

  /** Add a cell after `after` (at the end without one); returns the new cell's key. */
  add(kind: "code" | "markdown", after?: string): string | undefined {
    const disk = this.disk;
    if (!disk) return undefined;
    const taken = new Set(this.rows.map((row) => row.cell.id).filter((id) => id !== undefined));
    const cell = blankCell(kind, idsAllowed(disk.notebook) ? newId(taken) : undefined);
    const row: Row = { key: this.nextKey(), cell, ran: false };
    const current = this.rows;
    const at = current.findIndex((candidate) => candidate.key === after);
    this.structure(
      at < 0 ? [...current, row] : [...current.slice(0, at + 1), row, ...current.slice(at + 1)],
      after === undefined ? undefined : single(after),
      single(row.key),
    );
    return row.key;
  }

  /**
   * A copy of the cell right after it: the same source and metadata, a new id when the file has ids,
   * and no run count or outputs, because the copy has not run. Returns the copy's key.
   */
  duplicate(key: string): string | undefined {
    const disk = this.disk;
    const at = this.rows.findIndex((row) => row.key === key);
    const original = this.rows[at]?.cell;
    if (!disk || original === undefined) return undefined;
    const taken = new Set(this.rows.map((row) => row.cell.id).filter((id) => id !== undefined));
    const { id: _id, ...rest } = structuredClone(original);
    const identity = idsAllowed(disk.notebook) ? { id: newId(taken) } : {};
    const cell = (
      rest.cell_type === "code"
        ? { ...rest, ...identity, execution_count: null, outputs: [] }
        : { ...rest, ...identity }
    ) as Row["cell"];
    const row: Row = { key: this.nextKey(), cell, ran: false };
    const current = this.rows;
    this.structure(
      [...current.slice(0, at + 1), row, ...current.slice(at + 1)],
      single(key),
      single(row.key),
    );
    return row.key;
  }

  /** A run's output arrives: the first one replaces what the cell held, the rest follow it. */
  appendOutput(ref: CellRef, output: NbOutput, first: boolean): void {
    this.put((current) =>
      current.map((row) =>
        refersTo(ref, row) && row.cell.cell_type === "code"
          ? {
              ...row,
              ran: true,
              // A run shows its outputs again (JupyterLab's `CodeCell.execute` does): hidden ones would hide the new run.
              cell: withOutputs(
                first ? withOutputsHidden(row.cell, false) : row.cell,
                placeOutput(outputsOf(row.cell), output, first),
              ),
            }
          : row,
      ),
    );
  }

  /** `clear_output()` in a running cell: its outputs go now. */
  clearOutputs(ref: CellRef): void {
    this.put((current) =>
      current.map((row) =>
        refersTo(ref, row) && outputsOf(row.cell).length > 0
          ? { ...row, ran: true, cell: withOutputs(row.cell, []) }
          : row,
      ),
    );
  }

  /** A run ended: its count and its measured use are kept with the cell, and where it ran (ADR-0043). */
  recordRun(ref: CellRef, record: RunRecord): void {
    const place = this.disk?.kernel;
    this.put((current) =>
      current.map((row) =>
        refersTo(ref, row) && row.cell.cell_type === "code"
          ? { ...row, ran: true, cell: withRun(row.cell, record, place) }
          : row,
      ),
    );
  }

  /** A run that ended having printed nothing leaves the cell with no output, as a kernel would. */
  settleEmpty(ref: CellRef): void {
    this.put((current) =>
      current.map((row) =>
        refersTo(ref, row) && outputsOf(row.cell).length > 0
          ? { ...row, ran: true, cell: withOutputs(row.cell, []) }
          : row,
      ),
    );
  }
}
