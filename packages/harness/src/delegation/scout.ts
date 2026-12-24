import { capabilityExtension, type PiLike } from "../exposure.js";
import {
  DISCOVER_CAPABILITIES,
  DISCOVERY_CAPABILITIES,
  LEDGER_CAPABILITIES,
  LIBRARY_CAPABILITIES,
  WORKSPACE_CAPABILITIES,
} from "../manifests.js";
import { helperDefinition } from "./helpers.js";

/**
 * The capability catalog of a search task: only what its definition lists. `agents/scout.md` names each tool, not a
 * `library_*` prefix, because that namespace also holds imports and writes.
 */
export default function scout(pi: PiLike): void {
  const allowed = new Set(helperDefinition("scout").tools);
  capabilityExtension(
    [
      ...LEDGER_CAPABILITIES,
      ...LIBRARY_CAPABILITIES,
      ...DISCOVERY_CAPABILITIES,
      ...DISCOVER_CAPABILITIES,
      ...WORKSPACE_CAPABILITIES,
    ].filter((entry) => allowed.has(entry.tool)),
  )(pi);
}
