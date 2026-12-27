/**
 * Registers the tools over what the application keeps: always there, one at a time. They only read, but for the ones that say they
 * write (`writes`), which ask the person.
 */
import { askingWith, type NotebookExtensionHost, type NotebookTool } from "./notebook-tools.js";

export function readingExtension(
  tools: readonly NotebookTool[],
): (pi: Pick<NotebookExtensionHost, "registerTool">) => void {
  return (pi) => {
    for (const { name, label, description, parameters, writes = false, execute } of tools)
      pi.registerTool({
        name,
        label,
        description,
        parameters,
        executionMode: "sequential",
        defaultActive: true,
        exposure: "direct",
        annotations: {
          readOnlyHint: !writes,
          destructiveHint: false,
          idempotentHint: !writes,
          openWorldHint: false,
        },
        async execute(_id, params, signal, _onUpdate, context) {
          signal?.throwIfAborted();
          return execute(params, askingWith(context, signal));
        },
      });
  };
}
