/** Registers tools that only read what the application keeps: always there, one at a time, and they change nothing. */
import type { NotebookExtensionHost, NotebookTool } from "./notebook-tools.js";

export function readingExtension(
  tools: readonly NotebookTool[],
): (pi: Pick<NotebookExtensionHost, "registerTool">) => void {
  return (pi) => {
    for (const { name, label, description, parameters, execute } of tools)
      pi.registerTool({
        name,
        label,
        description,
        parameters,
        executionMode: "sequential",
        defaultActive: true,
        exposure: "direct",
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        async execute(_id, params, signal) {
          signal?.throwIfAborted();
          return execute(params);
        },
      });
  };
}
