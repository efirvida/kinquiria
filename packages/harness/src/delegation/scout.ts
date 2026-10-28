import { capabilityExtension, type PiLike } from "../exposure.js";
import {
  DISCOVER_CAPABILITIES,
  DISCOVERY_CAPABILITIES,
  LEDGER_CAPABILITIES,
  LIBRARY_CAPABILITIES,
  WORKSPACE_CAPABILITIES,
} from "../manifests.js";

/** Closed charter, not a library_* prefix: that namespace includes imports and writes. */
export const SCOUT_TOOLS: readonly string[] = [
  "read",
  "grep",
  "find",
  "ls",
  "capability_search",
  "capability_describe",
  "ledger_lineage",
  "ledger_impact",
  "ledger_stale",
  "ledger_drift",
  "discover_run",
  "discover_get",
  "discover_screen",
  "discover_status",
  "discovery_search",
  "library_list_libraries",
  "library_search_across",
  "library_reference_tree",
  "library_keyword_groups",
  "library_author_proposals",
  "library_keyword_candidates",
  "library_bibliometrics",
  "library_network",
  "library_network_export",
  "library_retrieve",
  "library_candidates",
  "library_plan_acquisition",
  "workspace_search",
  "workspace_read",
  "workspace_neighbors",
  "memory_search",
  "memory_get",
];
const allowed = new Set(SCOUT_TOOLS);
// Runtime-owned report submission and upward questions are not research/write authority.
const runtimeTools = new Set(["structured_output", "contact_supervisor"]);
const permitted = (name: string) => allowed.has(name) || runtimeTools.has(name);
const canonical = (name: string) => name.replace(/^mcp__custom-tools__/, "");

type ScoutPi = PiLike & {
  on(event: "session_start", handler: () => void): unknown;
  on(event: "tool_call", handler: (event: { toolName: string }) => unknown): unknown;
};

/** Scout-only extension: siblings and the orchestrator keep their existing capability catalog. */
export default function scout(pi: ScoutPi): void {
  capabilityExtension(
    [
      ...LEDGER_CAPABILITIES,
      ...LIBRARY_CAPABILITIES,
      ...DISCOVERY_CAPABILITIES,
      ...DISCOVER_CAPABILITIES,
      ...WORKSPACE_CAPABILITIES,
    ].filter((entry) => allowed.has(entry.tool)),
  )(pi);

  // Activate even defaultActive:false tools before the provider bridge opens its tool snapshot.
  // capability_call is not in the charter: it stays registered but inactive and blocked below, so the scout never runs a tool through it.
  // The agent's explicit tools list is the same allowlist; this also protects direct extension hosts.
  pi.on("session_start", () => {
    pi.setActiveTools(
      pi
        .getAllTools()
        .map((tool) => tool.name)
        .filter(permitted),
    );
  });
  // Defense in depth: even a later extension's activation cannot grant new scout authority.
  pi.on("tool_call", (event) =>
    permitted(canonical(event.toolName))
      ? undefined
      : {
          block: true,
          reason: "Tool is outside the scout's read-only literature charter.",
        },
  );
}
