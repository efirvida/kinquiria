/**
 * The agent's door to the notebook (feature `agent-notebook-tools`, S1–S3).
 *
 * The workbench owns the notebook protocol and the kernel; this module owns the
 * *contract* the agent's tools speak, so the names and shapes are settled before
 * any transport is chosen. Four tools, named with the Jupyter-MCP verbs where
 * they do not collide with Pi's own builtins:
 *
 *   use_notebook   read a notebook and its kernel state; it keeps nothing in scope
 *   notebook_read  the cells with their addresses and sources
 *   notebook_edit  write one cell, bound to the revision the caller read
 *   notebook_insert  add one cell, marked as the agent's and not run
 *   execute_cell   run one cell, addressed by id or by declared index
 *
 * `read` and `edit` are Pi builtin names, still reserved for subagent charters,
 * so ours are prefixed. The deviation is deliberate and recorded.
 *
 * A port that is absent is not a failure of the person's work: every tool says
 * plainly that notebooks are unreachable in this session, and nothing is thrown.
 */
import type { EntityKind } from "@kinquiria/core";
import type { CapabilityEntry } from "./manifests.js";
import {
  allowNotebookChange,
  askUntilSettled,
  type ConfirmAnswer,
  capped,
  type NotebookConfirmUi,
  type NotebookPermissions,
  type OnComputer,
} from "./notebook-gate.js";
import { RESULTS_CHECK_READ_ONLY, resultsCheckTools } from "./results-check-tools.js";
import { SCRIPT_READ_ONLY, type ScriptPort, scriptTools } from "./script-tools.js";
import { type ToolAnswer, toolResult } from "./tool-result.js";

/** One cell address: the nbformat id, or the cell's zero-based declared position. Never both. */
export type NotebookAddress = { readonly cellId: string } | { readonly cellIndex: number };

export interface NotebookSummary {
  readonly path: string;
  readonly cells: number;
  readonly revision: string;
  readonly language?: string;
  readonly problem?: string;
}

export interface NotebookCellView {
  readonly index: number;
  readonly id?: string;
  readonly type: string;
  readonly source: string;
  readonly executionCount?: number | null;
  readonly outputs?: number;
  /** What the cell's last run printed and returned, as text, as the file keeps it; figures are only named. */
  readonly result?: string;
}

export interface NotebookRead {
  readonly path: string;
  readonly revision: string;
  readonly cells: readonly NotebookCellView[];
  readonly kernel: {
    readonly available: boolean;
    readonly language?: string;
    readonly reason?: string;
  };
}

export type NotebookRun =
  | {
      readonly runId: string;
      /** How the run ended, when the port waited for it. */
      readonly status?: "ok" | "error" | "cancelled";
      /** What the cell printed and returned, as text, capped; the cell keeps the full outputs. */
      readonly outputs?: string;
      /** Why the file does not have what it printed. */
      readonly notKept?: string;
    }
  | { readonly status: "kernel_unavailable"; readonly reason: string };

export interface NotebookPort {
  list(): Promise<readonly NotebookSummary[]>;
  read(path: string): Promise<NotebookRead>;
  run(input: { readonly path: string } & NotebookAddress): Promise<NotebookRun>;
  save(input: {
    readonly path: string;
    readonly cells: readonly NotebookCellEdit[];
    readonly baseRevision: string;
  }): Promise<{ readonly revision: string }>;
  /** Adds one cell, bound to the revision the caller read; the new cell's place, and id when the file gives cells ids. */
  insertCell(
    input: NotebookCellInsert,
  ): Promise<{ readonly revision: string; readonly index: number; readonly cellId?: string }>;
}

/** A new cell the agent proposes: written into the file marked as the agent's, and not run (ADR-0033 decision 2). */
export interface NotebookCellInsert {
  readonly path: string;
  readonly baseRevision: string;
  readonly source: string;
  readonly type: "code" | "markdown";
  /** The cell it goes after; the end of the notebook without one. */
  readonly after?: NotebookAddress;
}

export interface NotebookCellEdit {
  readonly address: NotebookAddress;
  readonly source: string;
}

const conflict = (revision: string): ToolAnswer =>
  toolResult({ status: "conflict", problem: "the file changed since it was read", revision });

export const UNAVAILABLE =
  "Unavailable: this session has no notebook port, so notebooks and scripts are unreachable here. Nothing was read or run.";

const addressOf = (params: {
  cellId?: unknown;
  cellIndex?: unknown;
}): { readonly address: NotebookAddress } | { readonly problem: string } => {
  const byId = params.cellId !== undefined;
  const byIndex = params.cellIndex !== undefined;
  if (byId && byIndex) return { problem: "cellId or cellIndex, not both" };
  if (!byId && !byIndex) return { problem: "cellId or cellIndex is required" };
  if (byId && typeof params.cellId === "string" && params.cellId !== "")
    return { address: { cellId: params.cellId } };
  if (byIndex && Number.isInteger(params.cellIndex) && Number(params.cellIndex) >= 0)
    return { address: { cellIndex: Number(params.cellIndex) } };
  return { problem: "cellId must be a non-empty string and cellIndex a non-negative integer" };
};

/** The four tools, as plain descriptions the harness registers and a test can call. */
export interface NotebookTool {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  /** It changes a record of the project, and asks the person first. */
  readonly writes?: true;
  readonly execute: (
    params: Readonly<Record<string, unknown>>,
    context?: NotebookToolContext,
  ) => Promise<ToolAnswer>;
}

/** What a call brings: the person to ask. Absent: edits and runs refuse, reads are unaffected. */
export interface NotebookToolContext {
  readonly ui?: NotebookConfirmUi;
  /** The person stopped the answer. */
  readonly signal?: AbortSignal;
}

/** The permissions the person remembered (ADR-0052); absent: every edit and run asks. */
export interface NotebookToolOptions {
  readonly permissions?: NotebookPermissions;
  /** The notebooks and the scripts of a folder of another computer (ADR-0108 decision 20); it throws when there is no such folder. */
  readonly there?: (folder: string) => AnalysesThere;
}

export interface AnalysesThere {
  readonly computer: string;
  /** The whole path of the folder there. */
  readonly path: string;
  readonly notebooks: NotebookPort;
  readonly scripts: ScriptPort;
}

/** The parameter that says that the file is of a folder of another computer; none where there are no such folders. */
export const folderParameter = ({ there }: NotebookToolOptions) =>
  there === undefined
    ? {}
    : {
        folder: {
          type: "string",
          minLength: 1,
          description:
            "Only for a file of a folder of another computer: the id of that folder, as folders_read gives it. `path` is then inside of it, and what runs, runs there",
        },
      };

/** Where a call works, in the project or in a folder of another computer, and which answers given before cover it. */
export function workIn<P>(
  params: Readonly<Record<string, unknown>>,
  own: P | undefined,
  options: NotebookToolOptions,
  of: (there: AnalysesThere) => P,
): {
  readonly port: P | undefined;
  readonly asking: {
    readonly permissions: NotebookPermissions | undefined;
    readonly there?: OnComputer;
  };
} {
  if (params.folder === undefined || options.there === undefined)
    return { port: own, asking: { permissions: options.permissions } };
  const folder = String(params.folder);
  const there = options.there(folder);
  return {
    port: of(there),
    asking: {
      permissions: undefined,
      there: { folder, computer: there.computer, path: there.path },
    },
  };
}

const cellAt = (notebook: NotebookRead, address: NotebookAddress): NotebookCellView | undefined =>
  "cellId" in address
    ? notebook.cells.find((cell) => cell.id === address.cellId)
    : notebook.cells.find((cell) => cell.index === address.cellIndex);

const describeAddress = (address: NotebookAddress): string =>
  "cellId" in address ? `cell "${address.cellId}"` : `cell ${address.cellIndex}`;

/**
 * How a person is told which cell is meant: its place, counted from 1 as the card's "cell 4" and an inserted
 * cell's name are. The model's address (an id such as "a41f3f11", or a zero-based index) is for the tool.
 */
const placeOf = (cell: NotebookCellView): string => `cell ${cell.index + 1}`;

const path = {
  type: "string",
  minLength: 1,
  description: "Workspace-relative path of a notebook, for example analysis/coupons.ipynb",
};

export function notebookTools(
  own: NotebookPort | undefined,
  options: NotebookToolOptions = {},
): readonly NotebookTool[] {
  const folder = folderParameter(options);
  const at = (params: Readonly<Record<string, unknown>>) =>
    workIn(params, own, options, ({ notebooks }) => notebooks);
  const read = async (params: Record<string, unknown>): Promise<ToolAnswer> => {
    const { port } = at(params);
    if (port === undefined) return toolResult({ status: "unavailable", reason: UNAVAILABLE });
    const notebook = await port.read(String(params.path));
    return toolResult(notebook);
  };

  return [
    {
      name: "use_notebook",
      label: "Open a notebook",
      description:
        "Read one notebook: its revision, its cells with their addresses and saved results, and whether a kernel is available with the reason when it is not. Call it before reading cells or running one.",
      parameters: {
        type: "object",
        properties: { path, ...folder },
        required: ["path"],
        additionalProperties: false,
      },
      execute: read,
    },
    {
      name: "notebook_read",
      label: "Read notebook cells",
      description:
        "The notebook's cells with their address (id when the file has one, else the zero-based index), type, source, execution count, and result: what its last run printed and returned, as saved in the file. To know a result, read it here; run a cell only when it has none or its source changed since. Addresses are what execute_cell and notebook_edit expect.",
      parameters: {
        type: "object",
        properties: { path, ...folder },
        required: ["path"],
        additionalProperties: false,
      },
      execute: read,
    },
    {
      name: "notebook_edit",
      label: "Edit one notebook cell",
      description:
        "Replace one cell's source, bound to the revision you read: if the file changed since, the write is refused instead of overwriting someone's work. One cell per call.",
      parameters: {
        type: "object",
        properties: {
          path,
          ...folder,
          cellId: {
            type: "string",
            minLength: 1,
            description: "The cell's nbformat id, when it has one",
          },
          cellIndex: {
            type: "integer",
            minimum: 0,
            description: "The cell's zero-based declared position",
          },
          source: { type: "string", description: "The cell's new source, complete" },
          baseRevision: {
            type: "string",
            minLength: 1,
            description: "The revision returned by use_notebook",
          },
        },
        required: ["path", "source", "baseRevision"],
        additionalProperties: false,
      },
      execute: async (params, context) => {
        const { port, asking } = at(params);
        if (port === undefined) return toolResult({ status: "unavailable", reason: UNAVAILABLE });
        const addressed = addressOf(params);
        if ("problem" in addressed)
          return toolResult({ status: "invalid", problem: addressed.problem });
        if (typeof params.baseRevision !== "string" || params.baseRevision === "")
          return toolResult({
            status: "invalid",
            problem: "baseRevision is required: read the notebook first",
          });
        if (typeof params.source !== "string")
          return toolResult({ status: "invalid", problem: "source must be a string" });
        const notebookPath = String(params.path);
        const source = params.source;
        const notebook = await port.read(notebookPath);
        const cell = cellAt(notebook, addressed.address);
        if (cell === undefined)
          return toolResult({
            status: "invalid",
            problem: `${describeAddress(addressed.address)} does not exist in ${notebookPath}`,
          });
        if (notebook.revision !== params.baseRevision) return conflict(notebook.revision);
        const settled = await askUntilSettled(
          { revision: notebook.revision, cell },
          (state, moved) =>
            allowNotebookChange({
              kind: "edit",
              notebook: notebookPath,
              title: `Edit ${describeAddress(addressed.address)} of ${notebookPath}?`,
              message: ["Before:", capped(cell.source), "", "After:", capped(source)].join("\n"),
              cell: { name: placeOf(state.cell), before: cell.source, after: source },
              moved,
              ui: context?.ui,
              ...asking,
            }),
          async (asked) => {
            const now = await port.read(notebookPath);
            const same = cellAt(now, addressed.address);
            // Someone wrote in this very cell: the change was made from other words.
            return same?.source !== cell.source
              ? undefined
              : {
                  state: { revision: now.revision, cell: same },
                  moved: now.revision !== asked.revision,
                };
          },
        );
        if (settled.status === "declined") return toolResult({ status: "declined" });
        if (settled.status === "moved") return conflict((await port.read(notebookPath)).revision);
        const saved = await port.save({
          path: notebookPath,
          baseRevision: settled.state.revision,
          cells: [{ address: addressed.address, source }],
        });
        return toolResult({ status: "saved", revision: saved.revision });
      },
    },
    {
      name: "notebook_insert",
      label: "Add one notebook cell",
      description:
        "Add one new cell (code by default), after the cell you name or at the end, bound to the revision you read, with its complete source: never add an empty cell or a placeholder to edit afterwards, because the person is asked to allow each call. The cell is marked as written by the agent and is not run: call execute_cell with the id or index this answers to run it. One cell per call.",
      parameters: {
        type: "object",
        properties: {
          path,
          ...folder,
          source: { type: "string", description: "The new cell's source, complete" },
          type: { type: "string", enum: ["code", "markdown"], description: "Defaults to code" },
          afterCellId: {
            type: "string",
            minLength: 1,
            description: "Put the cell after the cell with this nbformat id",
          },
          afterCellIndex: {
            type: "integer",
            minimum: 0,
            description: "Put the cell after the cell at this zero-based position",
          },
          baseRevision: {
            type: "string",
            minLength: 1,
            description: "The revision returned by use_notebook",
          },
        },
        required: ["path", "source", "baseRevision"],
        additionalProperties: false,
      },
      execute: async (params, context) => {
        const { port, asking } = at(params);
        if (port === undefined) return toolResult({ status: "unavailable", reason: UNAVAILABLE });
        if (typeof params.baseRevision !== "string" || params.baseRevision === "")
          return toolResult({
            status: "invalid",
            problem: "baseRevision is required: read the notebook first",
          });
        if (typeof params.source !== "string")
          return toolResult({ status: "invalid", problem: "source must be a string" });
        const type = params.type ?? "code";
        if (type !== "code" && type !== "markdown")
          return toolResult({ status: "invalid", problem: "type must be code or markdown" });
        // The person is asked to allow each call: a cell to fill in afterwards would ask them twice for one cell.
        if (type === "code" && !hasCode(params.source))
          return toolResult({ status: "invalid", problem: NO_CODE });
        const named = addressOf({ cellId: params.afterCellId, cellIndex: params.afterCellIndex });
        const hasAfter = params.afterCellId !== undefined || params.afterCellIndex !== undefined;
        if (hasAfter && "problem" in named)
          return toolResult({
            status: "invalid",
            problem: named.problem.replaceAll("cell", "afterCell"),
          });
        const notebookPath = String(params.path);
        const notebook = await port.read(notebookPath);
        const after = hasAfter && "address" in named ? named.address : undefined;
        const source = params.source;
        /** The place the new cell will have: the card names it as any cell ("cell 6"). Nothing when `after` is gone. */
        const placeIn = (read: NotebookRead) => {
          if (after === undefined) return read.cells.length;
          const index = cellAt(read, after)?.index;
          return index === undefined ? undefined : index + 1;
        };
        const place = placeIn(notebook);
        if (place === undefined || (after !== undefined && cellAt(notebook, after) === undefined))
          return toolResult({
            status: "invalid",
            problem: `${after === undefined ? "the cell" : describeAddress(after)} does not exist in ${notebookPath}`,
          });
        if (notebook.revision !== params.baseRevision) return conflict(notebook.revision);
        const where = after === undefined ? "at the end" : `after ${describeAddress(after)}`;
        const settled = await askUntilSettled(
          { revision: notebook.revision, place },
          (state, moved) =>
            allowNotebookChange({
              kind: "edit",
              notebook: notebookPath,
              title: `Add a ${type} cell ${where} of ${notebookPath}?`,
              message: ["New cell:", capped(source)].join("\n"),
              // Shown as all additions.
              cell: { name: `cell ${state.place + 1}`, before: "", after: source },
              moved,
              ui: context?.ui,
              ...asking,
            }),
          async (asked) => {
            const now = await port.read(notebookPath);
            const next = placeIn(now);
            return next === undefined
              ? undefined
              : {
                  state: { revision: now.revision, place: next },
                  moved: now.revision !== asked.revision,
                };
          },
        );
        if (settled.status === "declined") return toolResult({ status: "declined" });
        if (settled.status === "moved") return conflict((await port.read(notebookPath)).revision);
        const inserted = await port.insertCell({
          path: notebookPath,
          baseRevision: settled.state.revision,
          source,
          type,
          ...(after === undefined ? {} : { after }),
        });
        return toolResult({ status: "saved", ...inserted });
      },
    },
    {
      name: "execute_cell",
      label: "Run one notebook cell",
      description:
        "Run one cell and wait for it to end. The answer says how it ended and what it printed (capped); the cell keeps its full outputs in the notebook. When the build has no kernel the answer says `kernel_unavailable` and why.",
      parameters: {
        type: "object",
        properties: {
          path,
          ...folder,
          cellId: {
            type: "string",
            minLength: 1,
            description: "The cell's nbformat id, when it has one",
          },
          cellIndex: {
            type: "integer",
            minimum: 0,
            description: "The cell's zero-based declared position",
          },
        },
        required: ["path"],
        additionalProperties: false,
      },
      execute: async (params, context) => {
        const { port, asking } = at(params);
        if (port === undefined) return toolResult({ status: "unavailable", reason: UNAVAILABLE });
        const addressed = addressOf(params);
        if ("problem" in addressed)
          return toolResult({ status: "invalid", problem: addressed.problem });
        const notebookPath = String(params.path);
        const notebook = await port.read(notebookPath);
        const cell = cellAt(notebook, addressed.address);
        if (cell === undefined)
          return toolResult({
            status: "invalid",
            problem: `${describeAddress(addressed.address)} does not exist in ${notebookPath}`,
          });
        // Nothing would run without a kernel, so there is nothing to ask about: the port says why.
        if (notebook.kernel.available) {
          const settled = await askUntilSettled(
            cell,
            (asked, moved) =>
              allowNotebookChange({
                kind: "run",
                notebook: notebookPath,
                title: `Run ${describeAddress(addressed.address)} of ${notebookPath}?`,
                message: capped(asked.source),
                cell: { name: placeOf(asked), after: asked.source },
                moved,
                ui: context?.ui,
                ...asking,
              }),
            async (asked) => {
              const now = cellAt(await port.read(notebookPath), addressed.address);
              return now === undefined
                ? undefined
                : { state: now, moved: now.source !== asked.source };
            },
          );
          if (settled.status === "declined") return toolResult({ status: "declined" });
          if (settled.status === "moved")
            return toolResult({
              status: "invalid",
              problem: "the cell is no longer in the notebook",
            });
        }
        const run = await port.run({ path: String(params.path), ...addressed.address });
        return toolResult(run);
      },
    },
  ];
}

/**
 * The Pi extension the workbench injects when it has a notebook to offer.
 *
 * These four tools are deliberately `direct` and active, unlike every other research tool: a
 * capability entry maps a name to a tool that a *static* extension registered, and these tools exist
 * only when the workbench injects them with a port. Registering them statically would put four
 * permanently unavailable names in the catalog (`capability tool not registered` in conformance), so
 * the injection itself is the gate instead of laziness. When no port exists, nothing is registered.
 */
/** The part of Pi's tool context this module reads: whether a person is there and how to ask them. */
export interface PiToolContext {
  readonly hasUI?: boolean;
  readonly ui?: { confirm(title: string, message: string, options?: unknown): Promise<unknown> };
}

/** The one method of Pi's extension API this module uses, stated structurally so harness keeps Pi's types out of its source. */
export interface NotebookExtensionHost {
  registerTool(tool: {
    name: string;
    label: string;
    description: string;
    parameters: Readonly<Record<string, unknown>>;
    executionMode: "sequential";
    defaultActive: boolean;
    exposure: "direct" | "deferred";
    annotations: {
      readOnlyHint: boolean;
      destructiveHint: boolean;
      idempotentHint: boolean;
      openWorldHint: boolean;
    };
    execute: (
      id: string,
      params: Readonly<Record<string, unknown>>,
      signal?: AbortSignal,
      onUpdate?: unknown,
      context?: PiToolContext,
    ) => Promise<ToolAnswer>;
  }): void;
}

/** Who a tool asks, over the dialogs of Pi. */
export function askingWith(
  context: PiToolContext | undefined,
  signal: AbortSignal | undefined,
): NotebookToolContext {
  const dialog = context?.ui;
  if (dialog === undefined) return {};
  return {
    ...(signal === undefined ? {} : { signal }),
    ui: {
      hasUI: Boolean(context?.hasUI),
      permit: async (title, message, permission) =>
        (await dialog.confirm(title, message, { signal, permission })) === true,
      // Pi's own dialogs answer a boolean. The workbench's UI context hands our options on and returns what it was
      // given, so the offer rides in the options and a richer answer (`ConfirmAnswer`) comes back; a context that
      // ignores the offer answers a boolean.
      confirm: async (title, message, offer) =>
        (await dialog.confirm(title, message, {
          signal,
          ...(offer === undefined ? {} : { remember: offer }),
        })) as boolean | ConfirmAnswer,
    },
  };
}

export function notebookExtension(
  port: NotebookPort | undefined,
  options: NotebookToolOptions = {},
  scripts?: ScriptPort,
): (pi: NotebookExtensionHost) => void {
  return (pi) => {
    const tools = [
      ...notebookTools(port, options),
      ...(scripts === undefined ? [] : scriptTools(scripts, options)),
      ...(scripts?.everything === undefined ? [] : resultsCheckTools(scripts.everything)),
    ];
    for (const tool of tools) {
      const readOnly = [READ_ONLY, SCRIPT_READ_ONLY, RESULTS_CHECK_READ_ONLY].some((names) =>
        names.has(tool.name),
      );
      pi.registerTool({
        name: tool.name,
        label: tool.label,
        description: tool.description,
        parameters: tool.parameters,
        executionMode: "sequential",
        defaultActive: true,
        exposure: "direct",
        annotations: {
          readOnlyHint: readOnly,
          destructiveHint: !readOnly,
          idempotentHint: readOnly,
          openWorldHint: false,
        },
        async execute(_id, params, signal, _onUpdate, context) {
          signal?.throwIfAborted();
          return tool.execute(params, askingWith(context, signal));
        },
      });
    }
  };
}

/** Reading changes nothing; editing and running do. */
/** What a code cell with nothing to run is answered: blank lines and comments are no code, in the languages notebooks are written in. */
const NO_CODE =
  "the source has no code: call notebook_insert once, with the complete source of the cell. Nothing was added and nobody was asked";
const hasCode = (source: string): boolean =>
  // "#eval" of Lean and "#include" of C++ are code: a comment is a "#" alone or with a space after it.
  source.split("\n").some((line) => !/^\s*(?:#(?:\s|$)|\/\/|$)/.test(line));

const READ_ONLY = new Set(["use_notebook", "notebook_read"]);

const manifest = (
  tool: string,
  capability: string,
  description: string,
  produces: readonly EntityKind[],
  limitations: string,
  readOnly: boolean,
): CapabilityEntry => ({
  tool,
  manifest: {
    capability,
    namespace: "code",
    version: "0.0.0",
    description,
    kind: "primitive",
    produces,
    consumes: [],
    emitsDerivation: "none",
    determinism: readOnly ? "deterministic" : "stochastic",
    network: "none",
    cost: { model: "none", wallSeconds: readOnly ? 2 : 60 },
    fallbackWhenUnavailable:
      "Without a notebook port the tool answers `unavailable` and nothing is read, written or run.",
    limitations,
  },
});

/**
 * The four capabilities of record, with their limits. They are **not** in the static capabilities
 * aggregate (see `notebookExtension`): the tools are injected, so a static capability name would point
 * at a tool that does not exist. Kept here as the manifest of record for the slice that registers them.
 */
export const NOTEBOOK_CAPABILITIES: readonly CapabilityEntry[] = [
  manifest(
    "use_notebook",
    "code.use_notebook",
    "Read one notebook's revision, cells and kernel truth.",
    [],
    "Reads one notebook per call; a notebook larger than the server's cap is refused, not truncated.",
    true,
  ),
  manifest(
    "notebook_read",
    "code.notebook_read",
    "List a notebook's cells with their addresses and sources.",
    [],
    "Cell outputs are counted, not returned; the run events carry the outputs themselves.",
    true,
  ),
  manifest(
    "notebook_edit",
    "code.notebook_edit",
    "Replace one cell's source, bound to the revision that was read.",
    [],
    "One cell per call and a stale `baseRevision` is refused; it never rewrites the rest of the file.",
    false,
  ),
  manifest(
    "notebook_insert",
    "code.notebook_insert",
    "Add one cell to a notebook, bound to the revision that was read, marked as the agent's and not run.",
    [],
    "One cell per call and a stale `baseRevision` is refused; the cell is not run until execute_cell is called and confirmed.",
    false,
  ),
  manifest(
    "execute_cell",
    "code.execute_cell",
    "Run one notebook cell in the notebook's kernel.",
    ["run"],
    "One cell per call, addressed by id or by declared index; outputs are events, not a return value.",
    false,
  ),
];
