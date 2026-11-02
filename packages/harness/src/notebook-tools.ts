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
  | { readonly runId: string }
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
}

export interface NotebookCellEdit {
  readonly address: NotebookAddress;
  readonly source: string;
}

/** What a tool returns: the text the model reads, plus the same facts for a view that wants them. */
export interface ToolAnswer {
  readonly content: { type: "text"; text: string }[];
  readonly details: unknown;
}

const answer = (details: unknown): ToolAnswer => ({
  content: [{ type: "text", text: JSON.stringify(details) }],
  details,
});

const UNAVAILABLE =
  "Unavailable: this session has no notebook port, so notebooks are unreachable here. Nothing was read or run.";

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
  readonly execute: (params: Readonly<Record<string, unknown>>) => Promise<ToolAnswer>;
}

const path = {
  type: "string",
  minLength: 1,
  description: "Workspace-relative path of a notebook, for example analysis/coupons.ipynb",
};

export function notebookTools(port: NotebookPort | undefined): readonly NotebookTool[] {
  const read = async (params: Record<string, unknown>): Promise<ToolAnswer> => {
    if (port === undefined) return answer({ status: "unavailable", reason: UNAVAILABLE });
    const notebook = await port.read(String(params.path));
    return answer(notebook);
  };

  return [
    {
      name: "use_notebook",
      label: "Open a notebook",
      description:
        "Read one notebook: its revision, its cells with their addresses, and whether a kernel is available with the reason when it is not. Call it before reading cells or running one.",
      parameters: {
        type: "object",
        properties: { path },
        required: ["path"],
        additionalProperties: false,
      },
      execute: read,
    },
    {
      name: "notebook_read",
      label: "Read notebook cells",
      description:
        "The notebook's cells with their address (id when the file has one, else the zero-based index), type, source, execution count and output count. Addresses are what execute_cell and notebook_edit expect.",
      parameters: {
        type: "object",
        properties: { path },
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
      execute: async (params) => {
        if (port === undefined) return answer({ status: "unavailable", reason: UNAVAILABLE });
        const addressed = addressOf(params);
        if ("problem" in addressed)
          return answer({ status: "invalid", problem: addressed.problem });
        if (typeof params.baseRevision !== "string" || params.baseRevision === "")
          return answer({
            status: "invalid",
            problem: "baseRevision is required: read the notebook first",
          });
        if (typeof params.source !== "string")
          return answer({ status: "invalid", problem: "source must be a string" });
        const saved = await port.save({
          path: String(params.path),
          baseRevision: String(params.baseRevision),
          cells: [{ address: addressed.address, source: String(params.source) }],
        });
        return answer({ status: "saved", revision: saved.revision });
      },
    },
    {
      name: "execute_cell",
      label: "Run one notebook cell",
      description:
        "Run one cell and return the run's id. Outputs arrive as the notebook's own run events, not in this answer. When the build has no kernel the answer says `kernel_unavailable` and why.",
      parameters: {
        type: "object",
        properties: {
          path,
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
      execute: async (params) => {
        if (port === undefined) return answer({ status: "unavailable", reason: UNAVAILABLE });
        const addressed = addressOf(params);
        if ("problem" in addressed)
          return answer({ status: "invalid", problem: addressed.problem });
        const run = await port.run({ path: String(params.path), ...addressed.address });
        return answer(run);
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
    ) => Promise<ToolAnswer>;
  }): void;
}

export function notebookExtension(
  port: NotebookPort | undefined,
): (pi: NotebookExtensionHost) => void {
  return (pi) => {
    for (const tool of notebookTools(port)) {
      const readOnly = READ_ONLY.has(tool.name);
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
        async execute(_id, params, signal) {
          signal?.throwIfAborted();
          return tool.execute(params);
        },
      });
    }
  };
}

/** Reading changes nothing; editing and running do. */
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
    "execute_cell",
    "code.execute_cell",
    "Run one notebook cell in the notebook's kernel.",
    ["run"],
    "One cell per call, addressed by id or by declared index; outputs are events, not a return value.",
    false,
  ),
];
