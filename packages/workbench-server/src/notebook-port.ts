/**
 * The agent's notebook port over the notebook service (feature `agent-notebook-tools`, S3).
 *
 * The tools speak {@link NotebookPort}; the workbench owns the protocol and, with it, the kernel and
 * the file. This adapter is the only place that translates one into the other, so the tools never
 * learn a protocol shape and the protocol never learns a tool shape.
 *
 * An edit is a read-modify-write bound to the revision the caller read: read the notebook, refuse if
 * the file moved underneath, replace exactly one cell's source, save under that revision. Nothing
 * else in the notebook changes — not the cell type, not the outputs, not the neighbours.
 */
import { randomBytes } from "node:crypto";
import type {
  NotebookCellEdit,
  NotebookCellView,
  NotebookPort,
  NotebookRead,
  NotebookRun,
  NotebookSummary,
  ResultsCheckPort,
  ScriptPort,
} from "@kinquiria/harness";
import type { DocumentService } from "./documents.js";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import { type NbCell, type NbOutput, sourceText } from "./ipynb.js";
import { type KernelInfo, NO_KERNEL_REASON } from "./kernel-sessions.js";
import {
  type CellAddress,
  cellPosition,
  type createNotebookService,
  type RunReport,
} from "./notebook.js";
import { joined, tableCsv } from "./notebook-notes.js";
import { runRecordOf } from "./run-record.js";
import type { ScriptsService } from "./scripts.js";

type Service = ReturnType<typeof createNotebookService>;

/** An 8-hex cell id, as the view makes them, that no cell of the notebook has. */
function newCellId(taken: ReadonlySet<string>): string {
  for (;;) {
    const id = randomBytes(4).toString("hex");
    if (!taken.has(id)) return id;
  }
}

/** How much of one cell's results a reading gives; the whole notebook's reading stays short enough to read. */
const SHOWN_RESULT = 1500;

const cellView = (cell: NbCell, index: number): NotebookCellView => ({
  index,
  ...(cell.id === undefined ? {} : { id: cell.id }),
  type: cell.cell_type,
  source: sourceText(cell),
  ...(cell.cell_type === "code"
    ? {
        executionCount: cell.execution_count,
        outputs: cell.outputs.length,
        ...(cell.outputs.length === 0 ? {} : { result: textOfOutputs(cell.outputs, SHOWN_RESULT) }),
      }
    : {}),
});

/** What Python says of an object that only the page can draw: "<IPython.core.display.HTML object>". */
const ONLY_DRAWN = /^<IPython\.core\.display\.\w+ object>$/;
/** The text of what was shown; of a table or a text that is only HTML, its cells as CSV or its words. */
const shownText = (plain: string, html: string | undefined): string =>
  html === undefined || (plain !== "" && !ONLY_DRAWN.test(plain.trim()))
    ? plain
    : (tableCsv(html)?.trimEnd() ??
      html
        .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim());

/** What a run printed, returned and raised, as the text an agent can read; images are named, not shown. */
export function textOfOutputs(outputs: readonly NbOutput[], limit = 4000): string {
  const parts = outputs.map((output) => {
    if (output.output_type === "stream") return String(output.text);
    if (output.output_type === "error") return `${output.ename}: ${output.evalue}`;
    const data = output.data as Readonly<Record<string, unknown>>;
    const text = shownText(joined(data["text/plain"]) ?? "", joined(data["text/html"]));
    const figure = data["image/png"] !== undefined || data["image/svg+xml"] !== undefined;
    return `${text}${figure ? `${text === "" ? "" : "\n"}[a figure was drawn]` : ""}`;
  });
  const all = parts.join("\n").trim();
  return all.length <= limit ? all : `${all.slice(0, limit)}\n[output cut at ${limit} characters]`;
}

/** The conversation a cell was written in, and how many messages of the person it had by then: the turn that wrote it. */
export interface WrittenIn {
  readonly id: string;
  said(): readonly string[];
}

export function createNotebookPort(
  service: Service,
  writtenIn?: WrittenIn,
  /** Why a cell does not run when no process is running; nothing where the run may start one. */
  onlyIfRunning?: () => string | undefined,
): NotebookPort {
  /**
   * The run's outputs and its record go into the cell, as the view does for a run it started (ADR-0051).
   * The file is read again and saved under the revision just read; a conflict is tried once more.
   */
  async function keepRun(
    input: { readonly path: string } & CellAddress,
    ended: { status: string; outputs: NbOutput[]; report: RunReport | undefined },
  ): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const current = await service.read({ path: input.path });
      const position = cellPosition(current.notebook.cells, input);
      const cells = current.notebook.cells.map((cell, index) => {
        if (index !== position || cell.cell_type !== "code") return cell;
        const mark = (cell.metadata as { kinquiria?: Record<string, unknown> }).kinquiria ?? {};
        const run =
          ended.report === undefined
            ? undefined
            : {
                ...runRecordOf(ended.report, current.kernel),
                at: new Date().toISOString(),
                by: "agent",
              };
        return {
          ...cell,
          outputs: ended.outputs,
          execution_count: ended.report?.executionCount ?? cell.execution_count,
          metadata: {
            ...(cell.metadata ?? {}),
            ...(run === undefined ? {} : { kinquiria: { ...mark, run } }),
          },
        };
      });
      try {
        await service.save({
          path: input.path,
          notebook: { ...current.notebook, cells },
          baseRevision: current.revision,
        });
        return;
      } catch (error) {
        if ((error as { code?: string }).code !== "conflict" || attempt === 1) throw error;
      }
    }
  }

  return {
    list: async (): Promise<readonly NotebookSummary[]> => (await service.list()).notebooks,
    read: async (path: string): Promise<NotebookRead> => {
      const answer = await service.read({ path });
      return {
        path,
        revision: answer.revision,
        cells: answer.notebook.cells.map(cellView),
        kernel: answer.kernel,
      };
    },
    run: async (input): Promise<NotebookRun> => {
      const only = onlyIfRunning?.();
      const started = await service.run(input, only === undefined ? {} : { onlyIfRunning: only });
      if (!("runId" in started)) return started;
      // The run is watched from its first event, so that its outputs reach the file whether or not a view is open.
      const ended = await new Promise<{
        status: "ok" | "error" | "cancelled";
        outputs: NbOutput[];
        report: RunReport | undefined;
      }>((resolve) => {
        const outputs: NbOutput[] = [];
        service.watch(started.runId, {
          output: (output) => outputs.push(output),
          done: (status, report) => resolve({ status, outputs, report }),
        });
      });
      const kept = await keepRun(input, ended).then(
        () => true,
        () => false,
      );
      return {
        runId: started.runId,
        status: ended.status,
        outputs: textOfOutputs(ended.outputs),
        ...(kept
          ? {}
          : {
              notKept:
                "The cell ran, but its outputs could not be written in the file. Tell the person.",
            }),
      };
    },
    insertCell: (input) =>
      domainAsync(async () => {
        const current = await service.read({ path: input.path });
        if (current.revision !== input.baseRevision)
          throw refusal("conflict", "the file changed since it was read", undefined, {
            revision: current.revision,
          });
        const cells = current.notebook.cells;
        const place =
          input.after === undefined ? cells.length : cellPosition(cells, input.after) + 1;
        const taken = new Set(cells.map((cell) => cell.id).filter((id) => id !== undefined));
        // nbformat 4.5 gave every cell an id; an older file's cells have none and a new one must not either.
        const id = (current.notebook.nbformat_minor ?? 0) >= 5 ? newCellId(taken) : undefined;
        const mark = {
          kinquiria: {
            origin: "agent",
            at: new Date().toISOString(),
            ...(writtenIn === undefined
              ? {}
              : { session: writtenIn.id, turn: writtenIn.said().length }),
          },
        };
        const fresh: NbCell =
          input.type === "code"
            ? {
                cell_type: "code",
                ...(id === undefined ? {} : { id }),
                execution_count: null,
                metadata: mark,
                outputs: [],
                source: input.source,
              }
            : {
                cell_type: "markdown",
                ...(id === undefined ? {} : { id }),
                metadata: mark,
                source: input.source,
              };
        const next = [...cells.slice(0, place), fresh, ...cells.slice(place)];
        const saved = await service.save({
          path: input.path,
          notebook: { ...current.notebook, cells: next },
          baseRevision: current.revision,
        });
        return {
          revision: saved.revision,
          index: place,
          ...(id === undefined ? {} : { cellId: id }),
        };
      }),
    save: (input: {
      readonly path: string;
      readonly cells: readonly NotebookCellEdit[];
      readonly baseRevision: string;
    }) =>
      domainAsync(async () => {
        if (input.cells.length !== 1)
          throw new InvalidParams("one cell per call, no more and no fewer");
        const [edit] = input.cells;
        if (edit === undefined) throw new InvalidParams("one cell per call");
        const current = await service.read({ path: input.path });
        if (current.revision !== input.baseRevision)
          throw refusal("conflict", "the file changed since it was read", undefined, {
            revision: current.revision,
          });
        const position = cellPosition(current.notebook.cells, edit.address);
        const cells = current.notebook.cells.map((cell, index) =>
          index === position ? { ...cell, source: edit.source } : cell,
        );
        return service.save({
          path: input.path,
          notebook: { ...current.notebook, cells },
          baseRevision: current.revision,
        });
      }),
  };
}

/** The agent's port over the scripts and their consoles (ADR-0073 decision 8). */
export function createScriptPort(
  scripts: ScriptsService,
  documents: DocumentService,
  kernel: () => KernelInfo,
  waiting: NonNullable<ScriptPort["waiting"]> = () => undefined,
  everything?: ResultsCheckPort,
): ScriptPort {
  return {
    ...(everything === undefined ? {} : { everything }),
    waiting,
    list: async () => (await scripts.list()).scripts.map((script) => script.path),
    read: (path) => domainAsync(async () => ({ path, ...(await scripts.readScript(path)) })),
    save: ({ path, text, baseRevision }) =>
      domainAsync(async () => {
        await scripts.readScript(path); // a script, and nothing else
        return documents.write({ path, text, baseRevision });
      }),
    unavailable: () => {
      const info = kernel();
      return info.available ? undefined : (info.reason ?? NO_KERNEL_REASON);
    },
    run: (input) =>
      domainAsync(async () => {
        const { started, end } = await scripts.begin(input, "agent");
        if (!("runId" in started) || end === undefined) return started;
        const ended = await end;
        return {
          runId: started.runId,
          status: ended.status,
          outputs: textOfOutputs(ended.outputs),
        };
      }),
  };
}
