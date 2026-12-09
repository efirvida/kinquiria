import { canonicalJson, sha256Hex } from "@kinquiria/ledger";
import { type AdmitImportInput, Counters, finalize, idsOnDisk } from "./admission.js";
import { type CatalogState, loadCatalogState, loadLibraryState } from "./catalog.js";
import { type AcquisitionRecord, LIBRARY_RECORD_VERSION } from "./records.js";

export const ACQUISITION_DIRECTORY = "library/acquisitions";

export interface RecordAcquisitionInput {
  readonly root: string;
  readonly sourceId: string;
  readonly ts: string;
  readonly status: AcquisitionRecord["status"];
  readonly attempts: AcquisitionRecord["attempts"];
  readonly versionId?: string;
  readonly assetIds?: readonly string[];
  readonly actor: { readonly id: string; readonly session?: string };
}

export interface RecordAcquisitionOutcome {
  readonly accepted: boolean;
  readonly replay: boolean;
  readonly acquisitionId?: string;
  readonly problems: readonly string[];
}

/** Each call is a new observation, not deduplication of an earlier failure. */
export async function recordAcquisition(
  input: RecordAcquisitionInput,
): Promise<RecordAcquisitionOutcome> {
  const { state } = loadCatalogState(input.root);
  if (!state.sources.some((source) => source.id === input.sourceId)) {
    return {
      accepted: false,
      replay: false,
      problems: [`source ${input.sourceId} does not exist`],
    };
  }
  const counters = new Counters();
  counters.seed("Z", idsOnDisk(input.root, ACQUISITION_DIRECTORY));
  const acquisitionId = counters.next("Z");
  const importId = `acquisition-${acquisitionId}`;
  const record: AcquisitionRecord = {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: acquisitionId,
    sourceId: input.sourceId,
    ts: input.ts.slice(0, 2000),
    status: input.status,
    attempts: input.attempts.slice(0, 30).map((attempt) => ({
      source: attempt.source.slice(0, 2000),
      url: attempt.url.split(/[?#]/)[0]?.slice(0, 2000) ?? "",
      outcome: attempt.outcome.slice(0, 2000),
      ...(attempt.detail === undefined ? {} : { detail: attempt.detail.slice(0, 2000) }),
      ...(attempt.profile === undefined
        ? {}
        : {
            profile: {
              id: attempt.profile.id.slice(0, 2000),
              origin: attempt.profile.origin,
              version: attempt.profile.version,
            },
          }),
    })),
    ...(input.versionId === undefined ? {} : { versionId: input.versionId }),
    ...(input.assetIds === undefined ? {} : { assetIds: input.assetIds }),
    provenance: { importId, origin: `record-acquisition:${acquisitionId}` },
  };
  // The allocated id is part of identity: equal calls are distinct observations,
  // while finalize retains its normal recoverable transaction replay semantics.
  const descriptor = { route: "record-acquisition", record };
  const pseudo: AdmitImportInput = {
    root: input.root,
    importId,
    format: "csl-json",
    adapterVersion: "record-acquisition.v1",
    payloadHash: sha256Hex(canonicalJson(descriptor)),
    entries: [],
    state: loadLibraryState(input.root),
    actor: input.actor,
    ts: record.ts,
  };
  const outcome = await finalize({
    input: pseudo,
    planned: [
      { kind: "acquisition", path: `${ACQUISITION_DIRECTORY}/${acquisitionId}.json`, record },
    ],
    entries: [],
    counters,
    identity: descriptor,
    extraCounts: {},
    note: `record acquisition ${acquisitionId} for ${input.sourceId}`,
  });
  return {
    accepted: outcome.accepted,
    replay: outcome.replay,
    acquisitionId,
    problems: outcome.problems,
  };
}

/** Newest timestamp first; record id breaks ties deterministically. Pure. */
export function acquisitionHistory(
  acquisitions: readonly AcquisitionRecord[],
  sourceId: string,
): readonly AcquisitionRecord[] {
  return acquisitions
    .filter((record) => record.sourceId === sourceId)
    .sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

export function lastAcquisition(
  acquisitions: readonly AcquisitionRecord[],
  sourceId: string,
): AcquisitionRecord | undefined {
  return acquisitionHistory(acquisitions, sourceId)[0];
}

export interface AcquisitionState {
  readonly state: "has_text" | "stored_no_text" | "never_tried" | "failed";
  readonly ts?: string;
  readonly status?: AcquisitionRecord["status"];
}

/** Actual assets take precedence over diagnostic outcomes, across all versions. */
export function acquisitionState(state: CatalogState, sourceId: string): AcquisitionState {
  const versionIds = new Set(
    state.versions.filter((version) => version.sourceId === sourceId).map((version) => version.id),
  );
  const assets = state.assets.filter((asset) => versionIds.has(asset.sourceVersionId));
  const last = lastAcquisition(state.acquisitions ?? [], sourceId);
  return {
    state: assets.some((asset) => asset.derivedFrom !== undefined)
      ? "has_text"
      : assets.length > 0
        ? "stored_no_text"
        : last === undefined
          ? "never_tried"
          : "failed",
    ...(last === undefined ? {} : { ts: last.ts, status: last.status }),
  };
}
