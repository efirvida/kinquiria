import { LEDGER_RESULT_LIMIT, queryLedger } from "../dist/index.js";

const string = { type: "string", minLength: 1 };
const location = {
  workspace: { ...string, description: "Explicit authorized local workspace root" },
  ledgerRoot: { ...string, description: "Existing ledger directory inside the workspace" },
};
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function tool(name, label, description, query, extra = {}, required = []) {
  return {
    name,
    label,
    description: `${description} Read-only: never writes, repairs or promotes. Supply workspace and ledgerRoot explicitly.`,
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    exposure: "deferred", // read-only: callable through capability_call without being declared
    annotations,
    parameters: { type: "object", properties: { ...location, ...extra }, required: ["workspace", "ledgerRoot", ...required], additionalProperties: false },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const details = await queryLedger(query, params);
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  };
}

/** Read-only ledger queries for the agent. Writing to a ledger is deliberately not offered here. */
export default function ledger(pi) {
  pi.registerTool(tool("ledger_lineage", "Claim lineage", `Walk from a claim to its evidence links and locators (at most ${LEDGER_RESULT_LIMIT} nodes).`, "lineage", { id: { ...string, description: "Claim id" } }, ["id"]));
  pi.registerTool(tool("ledger_impact", "Source impact", "List what needs reassessment if a source changes or is withdrawn.", "impact", { id: { ...string, description: "Source id" } }, ["id"]));
  pi.registerTool(tool("ledger_stale", "Stale dependents", "List dependents of retracted sources.", "stale"));
  pi.registerTool(tool("ledger_drift", "Ledger drift", "Report drift and conflicts between files and the recorded state.", "drift"));
  pi.registerTool(tool("ledger_findings", "Review findings", `List the failing checks on one subject as open, addressed or confirmed (at most ${LEDGER_RESULT_LIMIT}). Confirmed needs a later pass by a separate reviewer; a fix asserted by its author stays addressed.`, "findings", { id: { ...string, description: "Subject id" }, kind: { ...string, description: "Subject kind; claim when omitted" }, dimension: { ...string, description: "Optional check dimension" } }, ["id"]));
}
