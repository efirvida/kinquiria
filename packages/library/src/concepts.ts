/**
 * Bind keyword labels into a concept — ADR-0011 decisions 1 to 3, ADR-0005.
 *
 * The only way two labels that no normal form joins (an acronym and its expansion) become one
 * concept is an explicit, attributed binding recorded here. A label belongs to at most one
 * concept, so concepts never merge silently; undoing a binding is a separate, future decision.
 * Whether the person approving is who they say is the caller's business: `approvedBy` is a
 * recorded claim, not an authentication.
 */

import { canonicalJson, sha256Hex } from "@gentle-science/ledger";
import {
  type AdmitImportInput,
  Counters,
  finalize,
  idsOnDisk,
  type PlannedRecord,
} from "./admission.js";
import { loadCatalogState, loadLibraryState } from "./catalog.js";
import { CONCEPT_EQUIVALENCE_KIND, type ConceptRecord, LIBRARY_RECORD_VERSION } from "./records.js";

export const CONCEPT_DIRECTORY = "library/concepts";

export interface BindConceptInput {
  readonly root: string;
  readonly preferredLabel: string;
  /** At least two keyword label ids that are one concept. */
  readonly labelIds: readonly string[];
  /** Who approved the binding, for example `human:ada`. Required. */
  readonly approvedBy: string;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
}

export interface BindConceptOutcome {
  readonly accepted: boolean;
  readonly replay: boolean;
  readonly conceptId?: string;
  readonly problems: readonly string[];
}

export async function bindConcept(input: BindConceptInput): Promise<BindConceptOutcome> {
  const problems: string[] = [];
  if (input.approvedBy.trim() === "") problems.push("approvedBy: an approval needs a name");
  if (input.preferredLabel.trim() === "") problems.push("preferredLabel is required");
  const labelIds = [...new Set(input.labelIds)].sort();
  if (labelIds.length < 2) problems.push("a concept binds at least two labels");
  const { state } = loadCatalogState(input.root);
  for (const id of labelIds) {
    if (!state.keywordLabels.some((label) => label.id === id))
      problems.push(`label ${id} does not exist`);
    const owner = state.concepts.find((concept) =>
      concept.equivalences.some((e) => e.labelId === id),
    );
    const sameSet =
      owner !== undefined &&
      owner.equivalences.length === labelIds.length &&
      owner.equivalences.every((e) => labelIds.includes(e.labelId));
    if (owner !== undefined && !sameSet)
      problems.push(`label ${id} is already bound to concept ${owner.id}`);
  }
  if (problems.length > 0) return { accepted: false, replay: false, problems };

  const existing = state.concepts.find(
    (concept) =>
      concept.equivalences.length === labelIds.length &&
      concept.equivalences.every((e) => labelIds.includes(e.labelId)),
  );
  if (existing !== undefined)
    return { accepted: true, replay: true, conceptId: existing.id, problems: [] };

  const counters = new Counters();
  counters.seed("N", idsOnDisk(input.root, CONCEPT_DIRECTORY));
  const conceptId = counters.next("N");
  const importId = `concept-${conceptId}`;
  const record: ConceptRecord = {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: conceptId,
    preferredLabel: input.preferredLabel.trim(),
    equivalences: labelIds.map((labelId) => ({
      labelId,
      kind: CONCEPT_EQUIVALENCE_KIND.explicit,
      approvedBy: input.approvedBy.trim(),
    })),
    provenance: { importId, origin: `bind-concept:${conceptId}` },
  };
  const planned: PlannedRecord[] = [
    { kind: "concept", path: `${CONCEPT_DIRECTORY}/${conceptId}.json`, record },
  ];
  const descriptor = {
    route: "bind-concept",
    preferredLabel: record.preferredLabel,
    labelIds,
    approvedBy: record.equivalences[0]?.approvedBy,
  };
  const pseudo: AdmitImportInput = {
    root: input.root,
    importId,
    format: "csl-json",
    adapterVersion: "bind-concept.v1",
    payloadHash: sha256Hex(canonicalJson(descriptor)),
    entries: [],
    state: loadLibraryState(input.root),
    actor: input.actor,
    ts: input.ts,
  };
  const outcome = await finalize({
    input: pseudo,
    planned,
    entries: [],
    counters,
    identity: descriptor,
    extraCounts: {},
    note: `bind concept ${conceptId}: ${record.preferredLabel}`,
  });
  return {
    accepted: outcome.accepted,
    replay: outcome.replay,
    conceptId,
    problems: outcome.problems,
  };
}
