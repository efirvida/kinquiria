import {
  CURATION_CAPABILITIES,
  DISCOVERY_CAPABILITIES,
  EVIDENCE_CAPABILITIES,
  LEDGER_CAPABILITIES,
  LIBRARY_CAPABILITIES,
  PROPOSAL_CAPABILITIES,
  RECORD_CAPABILITIES,
  TAXONOMY_CAPABILITIES,
  WRITE_CAPABILITIES,
  capabilityExtension,
} from "../dist/index.js";

/** Lazy exposure (#28): the model sees `capability_search` and `capability_describe`; each capability's tool is activated by describing it. */
export default capabilityExtension([
  ...EVIDENCE_CAPABILITIES,
  ...LEDGER_CAPABILITIES,
  ...LIBRARY_CAPABILITIES,
  ...DISCOVERY_CAPABILITIES,
  ...WRITE_CAPABILITIES,
  ...RECORD_CAPABILITIES,
  ...PROPOSAL_CAPABILITIES,
  ...TAXONOMY_CAPABILITIES,
  ...CURATION_CAPABILITIES,
]);
