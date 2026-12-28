import { executeCompute, toldRun } from "../dist/index.js";
import { result } from "./_shared.js";

const string = { type: "string", minLength: 1 };
const paths = { type: "array", items: string, uniqueItems: true, maxItems: 100 };

/** Only this bounded command gets the person's grant; no unsandboxed fallback. */
export default function compute(pi) {
  pi.registerTool({
    name: "compute_execute",
    label: "Run a sandboxed command",
    description: "Run a bounded local command after a person confirms its exact file and network grants, with the programs of the project's environment when it has one. For a result the person keeps, write a script with file_suggest and run it with run_script instead. Network is off by default. Read and write paths must be existing regular files of at most 64 MiB. Paths are workspace-relative. Stores a Run with hashes, environment digest and logs, not a reproduction check. Refuses without a sandbox or interactive person.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    parameters: {
      type: "object",
      properties: {
        workspace: string,
        runsRoot: { ...string, description: "Dedicated workspace-relative Run record directory; never granted to the command" },
        command: string,
        reads: paths,
        writes: paths,
        networkHosts: { ...paths, description: "Explicit hostnames, optionally with ports; omitted means network off" },
        wallSeconds: { type: "number", exclusiveMinimum: 0, maximum: 600 },
      },
      required: ["workspace", "runsRoot", "command", "wallSeconds"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _update, ctx) {
      signal?.throwIfAborted();
      const details = await executeCompute(params, {
        ui: { hasUI: ctx?.hasUI === true, confirm: (title, message, permission) => ctx.ui.confirm(title, message, { permission, signal }) },
      });
      return result(toldRun(details));
    },
  });
}
