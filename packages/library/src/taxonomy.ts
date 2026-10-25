/**
 * A versioned taxonomy of themes — #174, ADR-0011 layer b, epic #162.
 *
 * Anyone (a person, the agent, an import from a controlled vocabulary) may propose a version;
 * only a person approves one. Every version carries the reserved abstention routes `none`,
 * `other` and `unclear`, added here and never accepted from the proposer, so a classifier can
 * always decline to pick. Changing anything produces a new version, and old versions stay
 * readable. Versions and approvals are separate, append-only records written through the
 * library's recoverable admission, like concept bindings.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson, sha256Hex } from "@gentle-science/ledger";
import {
  type AdmitImportInput,
  Counters,
  finalize,
  idsOnDisk,
  type PlannedRecord,
} from "./admission.js";
import { loadLibraryState } from "./catalog.js";
import {
  LIBRARY_RECORD_VERSION,
  RESERVED_THEME_IDS,
  RESERVED_THEMES,
  type TaxonomyApprovalRecord,
  type TaxonomyOrigin,
  type TaxonomyRecord,
  type TaxonomyTheme,
  validateTaxonomyApprovalRecord,
  validateTaxonomyRecord,
  validateTaxonomyThemes,
} from "./records.js";

export const TAXONOMY_DIRECTORY = "library/taxonomies";
export const TAXONOMY_APPROVAL_DIRECTORY = "library/taxonomy-approvals";

export interface TaxonomyVersion {
  readonly record: TaxonomyRecord;
  readonly version: number;
  readonly status: "pending" | "approved";
  readonly approvedBy?: string;
}

export interface TaxonomyOutcome {
  readonly accepted: boolean;
  readonly replay: boolean;
  readonly id?: string;
  readonly problems: readonly string[];
}

function readValid<T>(
  root: string,
  directory: string,
  validate: (v: unknown) => readonly unknown[],
): T[] {
  const dir = join(root, directory);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as T)
    .filter((record) => validate(record).length === 0);
}

/** Every version of every taxonomy (or of one), oldest first, with its approval status. */
export function taxonomyVersions(root: string, taxonomyId?: string): readonly TaxonomyVersion[] {
  const approvals = readValid<TaxonomyApprovalRecord>(
    root,
    TAXONOMY_APPROVAL_DIRECTORY,
    validateTaxonomyApprovalRecord,
  );
  return readValid<TaxonomyRecord>(root, TAXONOMY_DIRECTORY, validateTaxonomyRecord)
    .filter((r) => taxonomyId === undefined || r.taxonomyId === taxonomyId)
    .sort((a, b) =>
      a.taxonomyId === b.taxonomyId ? a.version - b.version : a.taxonomyId < b.taxonomyId ? -1 : 1,
    )
    .map((record) => {
      const approval = approvals.find((a) => a.taxonomyVersionId === record.id);
      return {
        record,
        version: record.version,
        status: approval ? "approved" : "pending",
        ...(approval ? { approvedBy: approval.approvedBy } : {}),
      };
    });
}

/** The latest approved version, or undefined if no version is approved yet. */
export function currentTaxonomy(root: string, taxonomyId: string): TaxonomyVersion | undefined {
  return taxonomyVersions(root, taxonomyId)
    .filter((v) => v.status === "approved")
    .at(-1);
}

const canonicalThemes = (themes: readonly TaxonomyTheme[]) =>
  canonicalJson([...themes].sort((a, b) => (a.id < b.id ? -1 : 1)) as never);

async function write(
  root: string,
  kind: PlannedRecord["kind"],
  path: string,
  record: object,
  importId: string,
  identity: Record<string, unknown>,
  actor: AdmitImportInput["actor"],
  ts: string,
  note: string,
) {
  const counters = new Counters();
  const pseudo: AdmitImportInput = {
    root,
    importId,
    format: "csl-json",
    adapterVersion: `${kind}.v1`,
    payloadHash: sha256Hex(canonicalJson(identity as never)),
    entries: [],
    state: loadLibraryState(root),
    actor,
    ts,
  };
  return finalize({
    input: pseudo,
    planned: [{ kind, path, record }],
    entries: [],
    counters,
    identity,
    extraCounts: {},
    note,
  });
}

/**
 * Propose a version: the next number for `taxonomyId`, pending until a person approves it.
 * The reserved routes are added here; a proposer that defines one is refused.
 */
export async function proposeTaxonomy(input: {
  readonly root: string;
  readonly taxonomyId: string;
  readonly themes: readonly TaxonomyTheme[];
  readonly origin: TaxonomyOrigin;
  readonly actor: AdmitImportInput["actor"];
  readonly ts: string;
}): Promise<TaxonomyOutcome> {
  const given = Array.isArray(input.themes) ? input.themes : [];
  const problems: string[] = [];
  for (const theme of given)
    if (RESERVED_THEME_IDS.includes((theme as { id?: string })?.id ?? ""))
      problems.push(`theme ${theme.id} is a reserved route and is added automatically`);
  const themes: TaxonomyTheme[] = [
    ...given.map((t) => ({
      ...t,
      includes: Array.isArray(t?.includes) ? t.includes : [],
      excludes: Array.isArray(t?.excludes) ? t.excludes : [],
    })),
    ...RESERVED_THEMES.map((t) => ({ ...t, includes: [], excludes: [] })),
  ];
  for (const p of validateTaxonomyThemes(themes)) problems.push(`${p.path}: ${p.message}`);
  if (problems.length) return { accepted: false, replay: false, problems };

  const previous = taxonomyVersions(input.root, input.taxonomyId).at(-1);
  if (previous && canonicalThemes(previous.record.themes) === canonicalThemes(themes))
    return { accepted: true, replay: true, id: previous.record.id, problems: [] };

  const counters = new Counters();
  counters.seed("X", idsOnDisk(input.root, TAXONOMY_DIRECTORY));
  const id = counters.next("X");
  const version = (previous?.version ?? 0) + 1;
  const importId = `taxonomy-${id}`;
  const record: TaxonomyRecord = {
    recordVersion: LIBRARY_RECORD_VERSION,
    id,
    taxonomyId: input.taxonomyId,
    version,
    themes,
    origin: input.origin,
    proposedBy: input.actor.id,
    ts: input.ts,
    provenance: {
      importId,
      origin:
        input.origin.kind === "vocabulary"
          ? `vocabulary:${input.origin.vocabulary}`
          : `propose-taxonomy:${id}`,
    },
  };
  const invalid = validateTaxonomyRecord(record);
  if (invalid.length)
    return {
      accepted: false,
      replay: false,
      problems: invalid.map((p) => `${p.path}: ${p.message}`),
    };
  const outcome = await write(
    input.root,
    "taxonomy",
    `${TAXONOMY_DIRECTORY}/${id}.json`,
    record,
    importId,
    {
      route: "propose-taxonomy",
      taxonomyId: input.taxonomyId,
      version,
      themes: canonicalThemes(themes),
    },
    input.actor,
    input.ts,
    `propose taxonomy ${input.taxonomyId} v${version}`,
  );
  return { accepted: outcome.accepted, replay: outcome.replay, id, problems: outcome.problems };
}

/** A person approves one version. Whether `approvedBy` is who they say is the caller's business. */
export async function approveTaxonomy(input: {
  readonly root: string;
  readonly taxonomyVersionId: string;
  readonly approvedBy: string;
  readonly actor: AdmitImportInput["actor"];
  readonly ts: string;
}): Promise<TaxonomyOutcome> {
  const problems: string[] = [];
  if (input.approvedBy.trim() === "") problems.push("approvedBy: an approval needs a name");
  const version = taxonomyVersions(input.root).find((v) => v.record.id === input.taxonomyVersionId);
  if (!version) problems.push(`taxonomy version ${input.taxonomyVersionId} does not exist`);
  if (problems.length) return { accepted: false, replay: false, problems };
  if (version?.status === "approved")
    return { accepted: true, replay: true, id: input.taxonomyVersionId, problems: [] };

  const counters = new Counters();
  counters.seed("XA", idsOnDisk(input.root, TAXONOMY_APPROVAL_DIRECTORY));
  const id = counters.next("XA");
  const importId = `taxonomy-approval-${id}`;
  const record: TaxonomyApprovalRecord = {
    recordVersion: LIBRARY_RECORD_VERSION,
    id,
    taxonomyVersionId: input.taxonomyVersionId,
    approvedBy: input.approvedBy.trim(),
    ts: input.ts,
    provenance: { importId, origin: `approve-taxonomy:${input.taxonomyVersionId}` },
  };
  const outcome = await write(
    input.root,
    "taxonomy-approval",
    `${TAXONOMY_APPROVAL_DIRECTORY}/${id}.json`,
    record,
    importId,
    {
      route: "approve-taxonomy",
      taxonomyVersionId: input.taxonomyVersionId,
      approvedBy: record.approvedBy,
    },
    input.actor,
    input.ts,
    `approve taxonomy version ${input.taxonomyVersionId}`,
  );
  return { accepted: outcome.accepted, replay: outcome.replay, id, problems: outcome.problems };
}
