/**
 * Explicit version attachment — ARCHITECTURE.md §22.2.1/§22.2.2, ADR-0005.
 *
 * Preprint, publication and correction are separate version records joined by
 * explicit relations. Nothing here infers that two metadata records are the same
 * work: the caller states the relation and the target version, and the library
 * refuses a relation to a version of another source. An optional asset pins the
 * exact bytes that version was read from, so evidence keeps pointing at the
 * bytes it was judged on.
 */

import { canonicalJson, sha256Hex } from "@gentle-science/ledger";
import {
  type AdmitImportInput,
  ASSET_DIRECTORY,
  asBytes,
  Counters,
  finalize,
  idsOnDisk,
  type PlannedRecord,
  VERSION_DIRECTORY,
} from "./admission.js";
import { loadCatalogState, loadLibraryState } from "./catalog.js";
import {
  type AssetMediaType,
  type AssetRecord,
  LIBRARY_RECORD_VERSION,
  type SourceVersionRecord,
  VERSION_KIND,
  type VersionKind,
  type VersionRelation,
  type VersionRelationKind,
} from "./records.js";

/** The exact bytes one version was read from. */
export interface AttachAssetInput {
  readonly mediaType: AssetMediaType;
  /** sha256 of the consulted bytes. */
  readonly byteHash: string;
  readonly bytes?: number;
  readonly retrievedFrom?: string;
  readonly retrievedAt?: string;
}

/** An explicit statement that this source has another version. */
export interface AttachVersionInput {
  readonly root: string;
  readonly sourceId: string;
  readonly versionKind: VersionKind;
  readonly title?: string;
  readonly issued?: string;
  readonly relations?: readonly {
    readonly kind: VersionRelationKind;
    readonly targetVersionId: string;
  }[];
  readonly asset?: AttachAssetInput;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
}

/** What an explicit attachment did. */
export interface AttachVersionOutcome {
  readonly accepted: boolean;
  readonly replay: boolean;
  readonly transactionId?: string;
  readonly versionId?: string;
  readonly assetId?: string;
  readonly problems: readonly string[];
}

/** Attach one explicit version (and optionally one asset) to an existing source. */
export async function attachVersion(input: AttachVersionInput): Promise<AttachVersionOutcome> {
  const { state } = loadCatalogState(input.root);
  const source = state.sources.find((candidate) => candidate.id === input.sourceId);
  if (source === undefined) {
    return {
      accepted: false,
      replay: false,
      problems: [`source ${input.sourceId} does not exist`],
    };
  }

  const relations: VersionRelation[] = [];
  const problems: string[] = [];
  for (const relation of input.relations ?? []) {
    const target = state.versions.find((version) => version.id === relation.targetVersionId);
    if (target === undefined) {
      problems.push(`relation target ${relation.targetVersionId} does not exist`);
      continue;
    }
    if (target.sourceId !== input.sourceId) {
      problems.push(
        `relation target ${target.id} belongs to ${target.sourceId}, not ${input.sourceId}: a version relation stays inside one work`,
      );
      continue;
    }
    relations.push({ kind: relation.kind, targetVersionId: relation.targetVersionId });
  }
  if (problems.length > 0) return { accepted: false, replay: false, problems };

  const counters = new Counters();
  counters.seed("V", idsOnDisk(input.root, VERSION_DIRECTORY));
  counters.seed("A", idsOnDisk(input.root, ASSET_DIRECTORY));
  const versionId = counters.next("V");
  const planned: PlannedRecord[] = [];

  let assetId: string | undefined;
  if (input.asset !== undefined) {
    assetId = counters.next("A");
    const asset: AssetRecord = {
      recordVersion: LIBRARY_RECORD_VERSION,
      id: assetId,
      sourceVersionId: versionId,
      mediaType: input.asset.mediaType,
      byteHash: input.asset.byteHash,
      ...(input.asset.bytes === undefined ? {} : { bytes: input.asset.bytes }),
      ...(input.asset.retrievedFrom === undefined
        ? {}
        : { retrievedFrom: input.asset.retrievedFrom }),
      ...(input.asset.retrievedAt === undefined ? {} : { retrievedAt: input.asset.retrievedAt }),
      provenance: { importId: `attach-${versionId}`, origin: `attach-version:${versionId}` },
    };
    planned.push({ kind: "asset", path: `${ASSET_DIRECTORY}/${assetId}.json`, record: asset });
  }

  const version: SourceVersionRecord = {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: versionId,
    sourceId: input.sourceId,
    versionKind: input.versionKind,
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.issued === undefined ? {} : { issued: input.issued }),
    relations,
    assetIds: assetId === undefined ? [] : [assetId],
    provenance: { importId: `attach-${versionId}`, origin: `attach-version:${versionId}` },
  };
  planned.push({
    kind: "version",
    path: `${VERSION_DIRECTORY}/${versionId}.json`,
    record: version,
  });

  const descriptor = {
    route: "attach-version",
    sourceId: input.sourceId,
    versionKind: input.versionKind,
    title: input.title ?? null,
    issued: input.issued ?? null,
    relations,
    assetHash: input.asset?.byteHash ?? null,
    assetMediaType: input.asset?.mediaType ?? null,
  };
  const pseudo: AdmitImportInput = {
    root: input.root,
    importId: `attach-${input.sourceId}-${versionId}`,
    format: "csl-json",
    adapterVersion: VERSION_KIND.other,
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
    note: `attach version ${versionId} to ${input.sourceId}`,
  });

  return {
    accepted: outcome.accepted,
    replay: outcome.replay,
    ...(outcome.transactionId === undefined ? {} : { transactionId: outcome.transactionId }),
    versionId,
    ...(assetId === undefined ? {} : { assetId }),
    problems: outcome.problems,
  };
}
