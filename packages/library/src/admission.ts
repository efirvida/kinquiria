/**
 * Admission — ADR-0005.
 *
 * This is the only step that writes canonical state, and it writes through the
 * M1 recoverable transaction protocol: one transaction per import, staged,
 * snapshotted, published and committed together. The transaction identity is the
 * import operation itself (import id, payload hash, adapter version, policy and
 * route), so replaying the same import is an idempotent protocol retry while a
 * new attempt is identified by a new import id.
 *
 * Nothing here decides identity: `resolveEntry` does. Admission records the
 * decision; a pending entry writes a visible, inert record and changes no
 * canonical count.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ACTIVITY_KIND, type EntityRef, EVENT_SCHEMA_VERSION, EVENT_TYPE } from "@kinquiria/core";
import {
  CANONICALIZATION_VERSION,
  canonicalJson,
  FileLedger,
  revisionHash,
  sha256Hex,
  TRANSACTION_PHASE,
  type TransactionRecord,
  validateIdentityEvent,
} from "@kinquiria/ledger";
import { loadCatalogState } from "./catalog.js";
import { mergeDescriptorFields, normalizeDescriptorValues } from "./descriptors.js";
import type { IngestedEntry } from "./ingest.js";
import { normalizeIdentifier, normalizeYear, parsePersonName, titleKey } from "./normalize.js";
import {
  AUTHOR_ROLE,
  type AuthorRecord,
  type AuthorshipRecord,
  BIBLIOGRAPHIC_ID_SCHEME,
  type BibliographicIdAssertion,
  type BibliographicIdScheme,
  CITATION_RELATION,
  type CitationEdgeRecord,
  type CitationMentionRecord,
  DESCRIPTOR_FIELDS,
  type DescriptorRecord,
  type ImportAlias,
  type ImportCoverage,
  type ImportEntryRecord,
  type ImportRecord,
  type ImportResolution,
  type KeywordLabelRecord,
  LIBRARY_RECORD_VERSION,
  type PendingReason,
  type PendingRecord,
  type SourceRecord,
  type SourceVersionRecord,
  VERSION_KIND,
  type VersionKind,
  validateAcquisitionRecord,
  validateAffiliationDecisionRecord,
  validateAffiliationProposalRecord,
  validateAssetRecord,
  validateAuthorAliasRecord,
  validateAuthorDecisionRecord,
  validateAuthorRecord,
  validateAuthorshipRecord,
  validateCitationEdgeRecord,
  validateCitationMentionRecord,
  validateConceptDecisionRecord,
  validateConceptRecord,
  validateDescriptorRecord,
  validateEquivalenceDecisionRecord,
  validateEquivalenceProposalRecord,
  validateImportRecord,
  validateKeywordLabelRecord,
  validatePendingRecord,
  validateSourceRecord,
  validateSourceVersionRecord,
  validateTaxonomyApprovalRecord,
  validateTaxonomyRecord,
  type WorkKind,
} from "./records.js";
import {
  type ExistingSource,
  type ResolutionDecision,
  type ResolvePolicy,
  resolveEntry,
  SourceIndex,
} from "./resolve.js";

/** What admission did per entry. Only `admitted-new` and `reused` touch canonical state. */
export interface AdmissionEntryOutcome {
  readonly position: number;
  readonly action: "admitted-new" | "reused" | "pending";
  readonly sourceId?: string;
  readonly versionId?: string;
  readonly pendingId?: string;
  readonly reason?: PendingReason;
  /** Present for a reference entry that resolved to an edge. */
  readonly edgeId?: string;
  /** Present for a reference entry that produced a mention. */
  readonly mentionId?: string;
}

/** How many canonical entities this admission created. A replay creates none. */
export interface AdmissionCounts {
  /** Absent when zero, preserving outcomes from imports without descriptors. */
  readonly descriptors?: number;
  readonly imports: number;
  readonly sources: number;
  readonly versions: number;
  readonly authors: number;
  readonly authorships: number;
  readonly keywords: number;
  readonly pending: number;
  readonly mentions: number;
  readonly edges: number;
}

/** The result of one admission attempt. */
export interface AdmissionOutcome {
  readonly accepted: boolean;
  /** True when this exact import was already committed: a protocol retry, not a new import. */
  readonly replay: boolean;
  readonly transactionId?: string;
  readonly entries: readonly AdmissionEntryOutcome[];
  readonly counts: AdmissionCounts;
  readonly problems: readonly string[];
}

/** The library state admission resolves against. Loaded by the caller (see `loadLibraryState`). */
export interface LibraryState {
  readonly sources: readonly ExistingSource[];
  readonly authors?: readonly AuthorRecord[];
  readonly authorships?: readonly AuthorshipRecord[];
  readonly keywordLabels?: readonly KeywordLabelRecord[];
  readonly pending?: readonly PendingRecord[];
  readonly edges?: readonly CitationEdgeRecord[];
}

/**
 * One admission request: an ingested import plus the state it is applied to.
 *
 * `importId` identifies the import attempt and is caller-owned, so it must be
 * unique per attempt: reusing it for a different payload is an error the
 * transaction protocol reports instead of overwriting the earlier record.
 */
export interface AdmitImportInput {
  /** Library root: entity files live under `<root>/library/`. */
  readonly root: string;
  readonly importId: string;
  readonly format: ImportRecord["format"];
  readonly adapterVersion: string;
  readonly payloadHash: string;
  readonly inputName?: string;
  readonly entries: readonly IngestedEntry[];
  readonly state: LibraryState;
  readonly policy?: ResolvePolicy;
  readonly actor: { readonly id: string; readonly session?: string };
  /** The observation time recorded on the transaction and the import record. */
  readonly ts: string;
  /** The provider whose recorded response was read, on provider routes. */
  readonly provider?: string;
  /** What that response returned, so a partial response stays visible. */
  readonly coverage?: ImportCoverage;
}

/** A reference admission needs the citing version every mention points at. */
export interface AdmitReferencesInput extends AdmitImportInput {
  readonly citingVersionId: string;
  /** The structural address of one reference inside the citing asset, when known. */
  readonly locatorOf?: (entry: IngestedEntry) => unknown;
}

export const IMPORT_DIRECTORY = "library/imports";
export const SOURCE_DIRECTORY = "library/sources";
export const VERSION_DIRECTORY = "library/versions";
export const AUTHOR_DIRECTORY = "library/authors";
export const AUTHORSHIP_DIRECTORY = "library/authorships";
export const KEYWORD_DIRECTORY = "library/keywords";
export const PENDING_DIRECTORY = "library/pending";
export const MENTION_DIRECTORY = "library/mentions";
export const EDGE_DIRECTORY = "library/edges";
export const ASSET_DIRECTORY = "library/assets";
export const DESCRIPTOR_DIRECTORY = "library/descriptors";

/** Per-prefix counters. Ids stay numeric and stable within one admission. */
export class Counters {
  private readonly highest = new Map<string, number>();
  private readonly created = new Map<string, number>();

  seed(prefix: string, ids: readonly string[]): void {
    let value = this.highest.get(prefix) ?? 0;
    for (const id of ids) {
      const match = /-(\d+)$/.exec(id);
      if (match?.[1] !== undefined) value = Math.max(value, Number(match[1]));
    }
    this.highest.set(prefix, value);
  }

  next(prefix: string): string {
    const value = (this.highest.get(prefix) ?? 0) + 1;
    this.highest.set(prefix, value);
    this.created.set(prefix, (this.created.get(prefix) ?? 0) + 1);
    return `${prefix}-${String(value).padStart(4, "0")}`;
  }

  createdCount(prefix: string): number {
    return this.created.get(prefix) ?? 0;
  }
}

/** Existing record ids in one library directory, read from the file names. */
export function idsOnDisk(root: string, directory: string): string[] {
  const full = join(root, directory);
  if (!existsSync(full)) return [];
  return readdirSync(full)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length));
}

export type RecordKind =
  | "acquisition"
  | "descriptor"
  | "import"
  | "source"
  | "version"
  | "author"
  | "authorship"
  | "keyword"
  | "pending"
  | "mention"
  | "edge"
  | "asset"
  | "concept"
  | "identity"
  | "taxonomy"
  | "taxonomy-approval"
  | "concept-decision"
  | "equivalence-proposal"
  | "equivalence-decision"
  | "author-decision"
  | "author-alias"
  | "affiliation-proposal"
  | "affiliation-decision";

export interface PlannedRecord {
  readonly kind: RecordKind;
  readonly path: string;
  readonly record: object;
}

function assertion(
  scheme: BibliographicIdScheme,
  rawValue: string,
  origin: string,
): BibliographicIdAssertion {
  const normalized = normalizeIdentifier(scheme, rawValue);
  return {
    scheme,
    value: normalized?.value ?? rawValue.trim(),
    origin,
    validationStatus: normalized === undefined ? "declared" : "normalized",
  };
}

/**
 * The identifiers an entry declares, in the owner's ladder order: a work
 * identifier first, then the serial. A serial confirmation never merges works on
 * its own (see `resolveEntry`), but the library must hold it to compare with.
 */
function declaredAssertions(entry: IngestedEntry, origin: string): BibliographicIdAssertion[] {
  const assertions: BibliographicIdAssertion[] = [];
  if (entry.fields.doi !== undefined) assertions.push(assertion("doi", entry.fields.doi, origin));
  if (entry.fields.issn !== undefined)
    assertions.push(assertion("issn", entry.fields.issn, origin));
  if (entry.fields.arxiv !== undefined)
    assertions.push(assertion("arxiv", entry.fields.arxiv, origin));
  if (entry.fields.isbn !== undefined)
    assertions.push(assertion("isbn", entry.fields.isbn, origin));
  if (entry.fields.openalex !== undefined)
    assertions.push(assertion("openalex", entry.fields.openalex, origin));
  if (entry.fields.url !== undefined) assertions.push(assertion("url", entry.fields.url, origin));
  return assertions;
}

/** The declared entry type only ranks a version; it never decides identity. */
function versionKindOf(entryType: string | undefined): VersionKind {
  const declared = (entryType ?? "").toLowerCase();
  if (declared.includes("preprint")) return VERSION_KIND.preprint;
  if (declared.length === 0) return VERSION_KIND.other;
  if (declared.includes("erratum")) return VERSION_KIND.erratum;
  if (declared.includes("correction")) return VERSION_KIND.correction;
  return VERSION_KIND.publication;
}

/** Bounded BibTeX classification; other adapters retain their existing work kind. */
function workKindOf(entry: IngestedEntry, format: ImportRecord["format"]): WorkKind {
  if (format !== "bibtex") return "article";
  switch (entry.fields.entryType?.toLowerCase()) {
    case "article":
      return "article";
    case "book":
    case "booklet":
    case "proceedings":
      return "book";
    case "inbook":
    case "incollection":
    case "inproceedings":
    case "conference":
      return "chapter";
    default:
      return "other";
  }
}

/** The import-scoped citekeys this import declared, with the entry hash each came from. */
function resolutionField(
  entries: readonly AdmissionEntryOutcome[],
  input: AdmitImportInput,
): {
  readonly entryRecords?: readonly ImportEntryRecord[];
  readonly resolutions?: readonly ImportResolution[];
} {
  if (entries.length === 0) return {};
  return {
    // Keep the original position diagnostics; never construct an invalid
    // additive retained record that would duplicate the rejection message.
    ...(input.entries.every((entry) => Number.isInteger(entry.position) && entry.position >= 0)
      ? { entryRecords: retainedEntries(input) }
      : {}),
    resolutions: entries.map((entry) => ({
      position: entry.position,
      action: entry.action,
      ...(entry.sourceId === undefined ? {} : { sourceId: entry.sourceId }),
      ...(entry.versionId === undefined ? {} : { versionId: entry.versionId }),
      ...(entry.pendingId === undefined ? {} : { pendingId: entry.pendingId }),
    })),
  };
}

function pendingIdentity(entry: IngestedEntry, citingVersionId?: string): string {
  return sha256Hex(
    canonicalJson(
      citingVersionId === undefined ? entry.fields : ["references", citingVersionId, entry.fields],
    ),
  );
}

function equivalentPending(
  records: readonly PendingRecord[],
  entry: IngestedEntry,
  citingVersionId?: string,
) {
  const identityKey = pendingIdentity(entry, citingVersionId);
  return records.find(
    (record) =>
      record.identityKey === identityKey ||
      (citingVersionId === undefined &&
        record.identityKey === undefined &&
        record.payloadHash === entry.rawHash),
  );
}

function retainedEntries(input: AdmitImportInput) {
  return input.entries.map((entry) => ({
    position: entry.position,
    rawText: entry.raw,
    rawHash: entry.rawHash,
    assertions: declaredAssertions(entry, `${input.importId}@${entry.position}`),
  }));
}

function aliasField(entries: readonly IngestedEntry[]): {
  readonly aliases?: readonly ImportAlias[];
} {
  const aliases = entries
    .filter((entry) => entry.key !== undefined)
    .map((entry) => ({
      position: entry.position,
      key: entry.key as string,
      rawHash: entry.rawHash,
    }));
  return aliases.length === 0 ? {} : { aliases };
}

export function asBytes(record: object): { bytes: string; canonicalHash: string } {
  const plain = record as Record<string, unknown>;
  const canonicalHash = revisionHash(plain);
  return { bytes: `${JSON.stringify({ ...plain, canonicalHash }, null, 2)}\n`, canonicalHash };
}

function zeroCounts(): AdmissionCounts {
  return {
    imports: 0,
    sources: 0,
    versions: 0,
    authors: 0,
    authorships: 0,
    keywords: 0,
    pending: 0,
    mentions: 0,
    edges: 0,
  };
}

function validateRecord(planned: PlannedRecord): readonly { path: string; message: string }[] {
  switch (planned.kind) {
    case "acquisition":
      return validateAcquisitionRecord(planned.record);
    case "descriptor":
      return validateDescriptorRecord(planned.record);
    case "import":
      return validateImportRecord(planned.record);
    case "source":
      return validateSourceRecord(planned.record);
    case "version":
      return validateSourceVersionRecord(planned.record);
    case "author":
      return validateAuthorRecord(planned.record);
    case "authorship":
      return validateAuthorshipRecord(planned.record);
    case "keyword":
      return validateKeywordLabelRecord(planned.record);
    case "pending":
      return validatePendingRecord(planned.record);
    case "mention":
      return validateCitationMentionRecord(planned.record);
    case "edge":
      return validateCitationEdgeRecord(planned.record);
    case "asset":
      return validateAssetRecord(planned.record);
    case "concept":
      return validateConceptRecord(planned.record);
    case "identity":
      return validateIdentityEvent(planned.record);
    case "taxonomy":
      return validateTaxonomyRecord(planned.record);
    case "taxonomy-approval":
      return validateTaxonomyApprovalRecord(planned.record);
    case "concept-decision":
      return validateConceptDecisionRecord(planned.record);
    case "equivalence-proposal":
      return validateEquivalenceProposalRecord(planned.record);
    case "equivalence-decision":
      return validateEquivalenceDecisionRecord(planned.record);
    case "author-decision":
      return validateAuthorDecisionRecord(planned.record);
    case "author-alias":
      return validateAuthorAliasRecord(planned.record);
    case "affiliation-proposal":
      return validateAffiliationProposalRecord(planned.record);
    case "affiliation-decision":
      return validateAffiliationDecisionRecord(planned.record);
  }
}

/** Admit one ingested import as a single recoverable transaction. */
export async function admitImport(input: AdmitImportInput): Promise<AdmissionOutcome> {
  const versions: SourceVersionRecord[] = input.state.sources.flatMap(
    (existing) => existing.versions ?? [],
  );
  const authors: AuthorRecord[] = [...(input.state.authors ?? [])];
  const authorships: AuthorshipRecord[] = [
    ...(input.state.authorships ?? loadCatalogState(input.root).state.authorships),
  ];
  /** The first label of each key, and the first author of each ORCID: the ones that are used again. */
  const labels = new Map<string, KeywordLabelRecord>();
  for (const label of input.state.keywordLabels ?? []) {
    const key = titleKey(label.label);
    if (!labels.has(key)) labels.set(key, label);
  }
  const authorOf = new Map<string, AuthorRecord>();
  const keepOrcids = (author: AuthorRecord) => {
    for (const { scheme, value } of author.orcids) {
      const orcid = normalizeIdentifier(scheme, value)?.value;
      if (orcid !== undefined && !authorOf.has(orcid)) authorOf.set(orcid, author);
    }
  };
  for (const author of authors) keepOrcids(author);
  const pending: PendingRecord[] = [...(input.state.pending ?? [])];

  // Id counters come from what is on disk, not from what the caller loaded:
  // a partially loaded state must never make two admissions pick the same id.
  const counters = new Counters();
  counters.seed("S", idsOnDisk(input.root, SOURCE_DIRECTORY));
  counters.seed("V", idsOnDisk(input.root, VERSION_DIRECTORY));
  counters.seed("P", idsOnDisk(input.root, AUTHOR_DIRECTORY));
  counters.seed("K", idsOnDisk(input.root, KEYWORD_DIRECTORY));
  counters.seed("Q", idsOnDisk(input.root, PENDING_DIRECTORY));
  counters.seed("H", idsOnDisk(input.root, AUTHORSHIP_DIRECTORY));

  counters.seed("D", idsOnDisk(input.root, DESCRIPTOR_DIRECTORY));
  const planned: PlannedRecord[] = [];
  const entries: AdmissionEntryOutcome[] = [];
  const descriptors = new Map<string, DescriptorRecord[]>();
  const planDescriptor = (entry: IngestedEntry, sourceId: string) => {
    const fields = normalizeDescriptorValues(
      Object.fromEntries(
        DESCRIPTOR_FIELDS.flatMap((key) => {
          const value = entry.fields[key];
          return value === undefined || (Array.isArray(value) && value.length === 0)
            ? []
            : [[key, value]];
        }),
      ),
    );
    if (Object.keys(fields).length === 0) return;
    const previous = descriptors.get(sourceId) ?? [];
    const record: DescriptorRecord = {
      recordVersion: LIBRARY_RECORD_VERSION,
      id: previous[0]?.id ?? counters.next("D"),
      sourceId,
      provider: input.provider ?? `import:${input.format}`,
      importId: input.importId,
      asOf: input.ts,
      fields,
      provenance: { importId: input.importId, origin: `${input.importId}@${entry.position}` },
    };
    previous.push(record);
    descriptors.set(sourceId, previous);
  };

  // Strong new-work evidence precedes uncertain siblings across the whole batch.
  // Historical pending decisions still block promotion; titles never merge works.
  const library = new SourceIndex(input.state.sources);
  const ranked = input.entries
    .map((entry, index) => ({
      entry,
      index,
      strong: resolveEntry({ entry, existing: library }).kind === "admit-new",
    }))
    .sort((a, b) => Number(b.strong) - Number(a.strong) || a.index - b.index);
  for (const { entry } of ranked) {
    const origin = `${input.importId}@${entry.position}`;
    let decision: ResolutionDecision = resolveEntry({
      entry,
      existing: library,
      ...(input.policy === undefined ? {} : { policy: input.policy }),
    });

    // An exact work identifier does not override an incompatible person at the
    // same declared position. The current adapters expose an ORCID only for a
    // single declared author; compare that position, never name equality.
    const declaredOrcid =
      entry.fields.authors?.length === 1 && entry.fields.orcid !== undefined
        ? normalizeIdentifier("orcid", entry.fields.orcid)?.value
        : undefined;
    if (decision.kind === "reuse" && declaredOrcid !== undefined) {
      const sourceId = decision.sourceId;
      const versionIds = new Set(
        versions.filter((version) => version.sourceId === sourceId).map((version) => version.id),
      );
      const acceptedOrcids = authorships
        .filter(
          (authorship) =>
            versionIds.has(authorship.sourceVersionId) &&
            authorship.position === 1 &&
            authorship.role === "author",
        )
        .flatMap(
          (authorship) => authors.find((author) => author.id === authorship.authorId)?.orcids ?? [],
        )
        .map((orcid) => normalizeIdentifier("orcid", orcid.value)?.value)
        .filter((orcid): orcid is string => orcid !== undefined);
      if (acceptedOrcids.some((orcid) => orcid !== declaredOrcid)) {
        decision = {
          kind: "pending",
          reason: "author-ambiguity",
          candidates: [
            { sourceId, score: 100, evidence: ["conflicting ORCID at author position 1"] },
          ],
          detail: `author position 1 ORCID ${declaredOrcid} conflicts with accepted ${acceptedOrcids.join(", ")}`,
        };
      }
    }

    // Equal declared fields identify pending input, never a canonical work.
    // Citekeys, positions and attempts remain on append-only import records.
    const identityKey = pendingIdentity(entry);
    const previous = equivalentPending(pending, entry);
    const entryTitleKey = titleKey(entry.fields.title ?? "");
    if (previous !== undefined) {
      entries.push({
        position: entry.position,
        action: "pending",
        pendingId: previous.id,
        reason: previous.reason,
      });
      continue;
    }
    if (
      decision.kind === "admit-new" &&
      entryTitleKey.length > 0 &&
      pending.some((record) => record.titleKey === entryTitleKey)
    ) {
      decision = {
        kind: "pending",
        reason: "no-identifier-match",
        candidates: [],
        detail: "title matches pending material; explicit identity resolution required",
      };
    }

    if (decision.kind === "pending") {
      const pendingId = counters.next("Q");
      const record: PendingRecord = {
        recordVersion: LIBRARY_RECORD_VERSION,
        id: pendingId,
        identityKey,
        ...(entryTitleKey.length === 0 ? {} : { titleKey: entryTitleKey }),
        reason: decision.reason,
        rawText: entry.raw,
        payloadHash: entry.rawHash,
        importId: input.importId,
        position: entry.position,
        candidateIds: decision.candidates.map((candidate) => candidate.sourceId),
        ...(decision.detail === undefined ? {} : { detail: decision.detail }),
      };
      pending.push(record);
      planned.push({ kind: "pending", path: `${PENDING_DIRECTORY}/${pendingId}.json`, record });
      entries.push({
        position: entry.position,
        action: "pending",
        pendingId,
        reason: decision.reason,
      });
      continue;
    }

    if (decision.kind === "reuse") {
      planDescriptor(entry, decision.sourceId);
      entries.push({ position: entry.position, action: "reused", sourceId: decision.sourceId });
      continue;
    }

    const keywordIds: string[] = [];
    for (const label of entry.fields.keywords ?? []) {
      const key = titleKey(label);
      if (key.length === 0) continue;
      const existing = labels.get(key);
      if (existing !== undefined) {
        if (!keywordIds.includes(existing.id)) keywordIds.push(existing.id);
        continue;
      }
      const keywordId = counters.next("K");
      const record: KeywordLabelRecord = {
        recordVersion: LIBRARY_RECORD_VERSION,
        id: keywordId,
        label,
        vocabulary: "declared",
        provenance: { importId: input.importId, origin },
      };
      labels.set(key, record);
      planned.push({ kind: "keyword", path: `${KEYWORD_DIRECTORY}/${keywordId}.json`, record });
      keywordIds.push(keywordId);
    }

    const sourceId = counters.next("S");
    planDescriptor(entry, sourceId);
    const source: SourceRecord = {
      recordVersion: LIBRARY_RECORD_VERSION,
      id: sourceId,
      title: (entry.fields.title ?? "") as string,
      workKind: workKindOf(entry, input.format),
      ...(/^(inproceedings|conference|incollection|inbook|chapter)$/i.test(
        entry.fields.entryType ?? "",
      )
        ? { isbnScope: "container" as const }
        : {}),
      externalIds: declaredAssertions(entry, origin),
      keywordLabels: keywordIds,
      collectionIds: [],
      provenance: { importId: input.importId, origin },
    };

    const versionId = counters.next("V");
    const year = entry.fields.year === undefined ? undefined : normalizeYear(entry.fields.year);
    const version: SourceVersionRecord = {
      recordVersion: LIBRARY_RECORD_VERSION,
      id: versionId,
      sourceId,
      versionKind: versionKindOf(entry.fields.entryType),
      ...(entry.fields.title === undefined ? {} : { title: entry.fields.title }),
      ...(entry.fields.abstract?.trim() ? { abstract: entry.fields.abstract.trim() } : {}),
      ...(year === undefined ? {} : { issued: String(year) }),
      ...Object.fromEntries(
        (["entryType", "container", "volume", "pages", "publisher"] as const)
          .filter((field) => entry.fields[field] !== undefined)
          .map((field) => [field, entry.fields[field]]),
      ),
      relations: [],
      assetIds: [],
      provenance: { importId: input.importId, origin },
    };

    const declaredAuthors = entry.fields.authors ?? [];
    declaredAuthors.forEach((declared, index) => {
      const parsed = parsePersonName(
        declared,
        input.format === "bibtex" && input.adapterVersion !== "adapter.bibtex.v1",
      );
      const displayName =
        parsed.given === undefined
          ? (parsed.family ?? declared)
          : `${parsed.given} ${parsed.family ?? ""}`.trim();

      // Same name never merges people (ADR-0005): reuse needs a declared ORCID
      // that an existing author already carries.
      const detail = entry.fields.authorDetails?.[index];
      const declaredOrcid =
        detail?.orcid ?? (declaredAuthors.length === 1 ? entry.fields.orcid : undefined);
      // A provider's ORCID is used only when it is valid (checksum); otherwise the author has none.
      const wantedOrcid =
        declaredOrcid === undefined
          ? undefined
          : normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.orcid, declaredOrcid)?.value;
      const affiliations = (detail?.affiliations ?? []).map((a) => ({
        text: a.name,
        ...(a.ror === undefined ? {} : { ror: a.ror }),
        ...(a.country === undefined ? {} : { country: a.country }),
      }));
      const reusable = wantedOrcid === undefined ? undefined : authorOf.get(wantedOrcid);
      const author: AuthorRecord = reusable ?? {
        recordVersion: LIBRARY_RECORD_VERSION,
        id: counters.next("P"),
        displayName,
        ...(parsed.family === undefined ? {} : { familyName: parsed.family }),
        ...(parsed.given === undefined ? {} : { givenName: parsed.given }),
        orcids:
          wantedOrcid === undefined
            ? []
            : [assertion(BIBLIOGRAPHIC_ID_SCHEME.orcid, wantedOrcid, origin)],
        ...(detail?.openalex === undefined
          ? {}
          : {
              providerIds: [assertion(BIBLIOGRAPHIC_ID_SCHEME.openalex, detail.openalex, origin)],
            }),
        aliases: [],
        provenance: { importId: input.importId, origin },
      };
      if (reusable === undefined) {
        authors.push(author);
        keepOrcids(author);
        planned.push({
          kind: "author",
          path: `${AUTHOR_DIRECTORY}/${author.id}.json`,
          record: author,
        });
      }

      const authorshipId = counters.next("H");
      const authorship: AuthorshipRecord = {
        recordVersion: LIBRARY_RECORD_VERSION,
        id: authorshipId,
        sourceVersionId: versionId,
        authorId: author.id,
        position: index + 1,
        role: AUTHOR_ROLE.author,
        ...(affiliations.length === 0 ? {} : { affiliations }),
        provenance: { importId: input.importId, origin },
      };
      authorships.push(authorship);
      planned.push({
        kind: "authorship",
        path: `${AUTHORSHIP_DIRECTORY}/${authorshipId}.json`,
        record: authorship,
      });
    });

    versions.push(version);
    library.add({ source, versions: [version] });
    planned.push({ kind: "source", path: `${SOURCE_DIRECTORY}/${sourceId}.json`, record: source });
    planned.push({
      kind: "version",
      path: `${VERSION_DIRECTORY}/${versionId}.json`,
      record: version,
    });
    entries.push({ position: entry.position, action: "admitted-new", sourceId, versionId });
  }
  for (const records of descriptors.values()) {
    const record = records[0] as DescriptorRecord;
    // Validate each assertion before merging, so a valid sibling cannot mask bad input.
    const invalid = records.find((item) => validateDescriptorRecord(item).length > 0);
    planned.push({
      kind: "descriptor",
      path: `${DESCRIPTOR_DIRECTORY}/${record.id}.json`,
      record:
        invalid ??
        (records.length === 1 ? record : { ...record, fields: mergeDescriptorFields(records) }),
    });
  }
  const ordered = ranked
    .map(({ index }, offset) => ({ index, outcome: entries[offset] as AdmissionEntryOutcome }))
    .sort((a, b) => a.index - b.index);
  entries.splice(0, entries.length, ...ordered.map(({ outcome }) => outcome));

  const importRecord: ImportRecord = {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: input.importId,
    format: input.format,
    adapterVersion: input.adapterVersion,
    inputName: input.inputName ?? "<inline>",
    payloadHash: input.payloadHash,
    entries: input.entries.length,
    ...aliasField(input.entries),
    ...resolutionField(entries, input),
    ...(input.provider === undefined ? {} : { provider: input.provider }),
    ...(input.coverage === undefined ? {} : { coverage: input.coverage }),
    admittedAt: input.ts,
  };
  planned.push({
    kind: "import",
    path: `${IMPORT_DIRECTORY}/${importRecord.id}.json`,
    record: importRecord,
  });

  return finalize({
    input,
    planned,
    entries,
    counters,
    identity: {
      importId: input.importId,
      format: input.format,
      adapterVersion: input.adapterVersion,
      payloadHash: input.payloadHash,
      policy: input.policy ?? {},
      route: "import",
    },
    extraCounts: {},
  });
}

export interface FinalizeRequest {
  readonly input: AdmitImportInput;
  readonly planned: readonly PlannedRecord[];
  readonly entries: readonly AdmissionEntryOutcome[];
  readonly counters: Counters;
  /** The complete operation descriptor that becomes the transaction identity. */
  readonly identity: Readonly<Record<string, unknown>>;
  readonly extraCounts: { readonly mentions?: number; readonly edges?: number };
  readonly note?: string;
}

/** Validate, then write the whole plan as one recoverable transaction. */
export async function finalize(request: FinalizeRequest): Promise<AdmissionOutcome> {
  const { input, planned, entries, counters } = request;
  const problems: string[] = [];
  for (const plannedRecord of planned) {
    for (const problem of validateRecord(plannedRecord)) {
      problems.push(`${plannedRecord.path}: ${problem.path}: ${problem.message}`);
    }
  }
  if (problems.length > 0) {
    return { accepted: false, replay: false, entries, counts: zeroCounts(), problems };
  }

  const files = planned.map((plannedRecord) => ({
    path: plannedRecord.path,
    ...asBytes(plannedRecord.record),
  }));
  // The identity is the import OPERATION, not the library state: a retry of the
  // same import is the same operation even when the library changed in between,
  // and the caller distinguishes a new attempt by using a new import id.
  const identity = canonicalJson(request.identity);
  const digest = sha256Hex(identity);
  const transactionId = `tx-${digest.slice(7, 19)}`;
  const eventId = `ev-${digest.slice(19, 31)}`;

  const generated: EntityRef[] = [
    ...entries
      .filter((entry) => entry.action === "admitted-new")
      .map((entry) => ({ kind: "source" as const, id: entry.sourceId as string })),
    ...entries
      .filter((entry) => entry.action === "pending")
      .map((entry) => ({ kind: "decision" as const, id: entry.pendingId as string })),
    { kind: "task", id: input.importId },
  ];

  const event = {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: eventId,
    ts: input.ts,
    type: EVENT_TYPE.derivation,
    activity: {
      kind: ACTIVITY_KIND.extraction,
      instrument: input.adapterVersion,
      capabilityVersion: "library.m2a.1",
    },
    used: [],
    generated,
    agent: { id: input.actor.id },
    outcome: "success",
    note: request.note ?? `library import ${input.importId} (${input.format})`,
  };

  const transaction: TransactionRecord = {
    schemaVersion: 1,
    transactionId,
    phase: TRANSACTION_PHASE.commit,
    ts: input.ts,
    author: {
      id: input.actor.id,
      ...(input.actor.session === undefined ? {} : { session: input.actor.session }),
    },
    baseRevisions: [],
    changes: files.map((file) => ({
      path: file.path,
      operation: "create" as const,
      newByteHash: sha256Hex(file.bytes),
      newCanonicalHash: file.canonicalHash,
    })),
    canonicalization: CANONICALIZATION_VERSION,
    eventId,
    note: request.note ?? `library import ${input.importId}`,
  };

  const contents: Record<string, string> = {};
  for (const file of files) contents[file.path] = file.bytes;

  const ledger = new FileLedger(input.root);
  const before = ledger.watermark();
  const admission = await ledger.commitTransaction({ transaction, event, contents });
  if (!admission.accepted) {
    return {
      accepted: false,
      replay: false,
      ...(admission.transactionId === undefined ? {} : { transactionId: admission.transactionId }),
      entries,
      counts: zeroCounts(),
      problems: [...admission.problems],
    };
  }
  const replay = ledger.watermark().committedTransactions === before.committedTransactions;
  if (replay) {
    return {
      accepted: true,
      replay: true,
      transactionId,
      entries,
      counts: zeroCounts(),
      problems: [],
    };
  }

  return {
    accepted: true,
    replay: false,
    transactionId,
    entries,
    counts: {
      ...(counters.createdCount("D") === 0 ? {} : { descriptors: counters.createdCount("D") }),
      imports: 1,
      sources: counters.createdCount("S"),
      versions: counters.createdCount("V"),
      authors: counters.createdCount("P"),
      authorships: counters.createdCount("H"),
      keywords: counters.createdCount("K"),
      pending: counters.createdCount("Q"),
      mentions: request.extraCounts.mentions ?? 0,
      edges: request.extraCounts.edges ?? 0,
    },
    problems: [],
  };
}

/**
 * Admit references extracted from one citing document.
 *
 * This route never creates a canonical source: a reference that does not resolve
 * to an existing source stays pending, so a citation cannot invent a work. A
 * resolved reference gets a mention with its raw text and locator, and an edge
 * that already exists for that (citing version, cited source, relation) is
 * reused instead of duplicated. Mention identity is (citing version, exact input
 * payload hash, position), independent of import attempt, actor or timestamp.
 * Import records retain the input hash, so even existing mentions need no rewrite.
 */
export async function admitReferences(input: AdmitReferencesInput): Promise<AdmissionOutcome> {
  const stored = loadCatalogState(input.root).state;
  const edges: CitationEdgeRecord[] = [...stored.edges];
  const pending: PendingRecord[] = [...(input.state.pending ?? [])];
  const inputHashes = new Map(stored.imports.map((record) => [record.id, record.payloadHash]));
  const mentionKey = (versionId: string, payloadHash: string, position: number): string =>
    canonicalJson([versionId, payloadHash, position]);
  const mentionsByInput = new Map<string, CitationMentionRecord>();
  for (const mention of stored.mentions) {
    const payloadHash = inputHashes.get(mention.importId);
    if (mention.citingVersionId !== undefined && payloadHash !== undefined) {
      mentionsByInput.set(
        mentionKey(mention.citingVersionId, payloadHash, mention.position),
        mention,
      );
    }
  }

  const counters = new Counters();
  counters.seed("S", idsOnDisk(input.root, SOURCE_DIRECTORY));
  counters.seed("V", idsOnDisk(input.root, VERSION_DIRECTORY));
  counters.seed("P", idsOnDisk(input.root, AUTHOR_DIRECTORY));
  counters.seed("K", idsOnDisk(input.root, KEYWORD_DIRECTORY));
  counters.seed("Q", idsOnDisk(input.root, PENDING_DIRECTORY));
  counters.seed("H", idsOnDisk(input.root, AUTHORSHIP_DIRECTORY));
  counters.seed("M", idsOnDisk(input.root, MENTION_DIRECTORY));
  counters.seed("E", idsOnDisk(input.root, EDGE_DIRECTORY));

  const planned: PlannedRecord[] = [];
  const entries: AdmissionEntryOutcome[] = [];
  const library = new SourceIndex(input.state.sources.map(({ source }) => ({ source })));

  for (const entry of input.entries) {
    const origin = `${input.importId}@${entry.position}`;
    const key = mentionKey(input.citingVersionId, input.payloadHash, entry.position);
    const previous = mentionsByInput.get(key);
    const previousEdge =
      previous?.edgeId === undefined
        ? undefined
        : edges.find((edge) => edge.id === previous.edgeId);
    if (previous !== undefined && previousEdge !== undefined) {
      entries.push({
        position: entry.position,
        action: "reused",
        sourceId: previousEdge.citedSourceId,
        edgeId: previousEdge.id,
        mentionId: previous.id,
      });
      continue;
    }
    const decision = resolveEntry({
      entry,
      existing: library,
      ...(input.policy === undefined ? {} : { policy: input.policy }),
    });

    if (decision.kind !== "reuse") {
      const previousPending = equivalentPending(pending, entry, input.citingVersionId);
      if (previousPending !== undefined) {
        entries.push({
          position: entry.position,
          action: "pending",
          pendingId: previousPending.id,
          reason: previousPending.reason,
        });
        continue;
      }
      const pendingId = counters.next("Q");
      const record: PendingRecord = {
        recordVersion: LIBRARY_RECORD_VERSION,
        id: pendingId,
        identityKey: pendingIdentity(entry, input.citingVersionId),
        citingVersionId: input.citingVersionId,
        // A reference never creates a source, so a missing title is unresolved,
        // not a failed new-source admission (the import route's title guard).
        reason:
          decision.kind === "pending" && entry.fields.title !== undefined
            ? decision.reason
            : "no-identifier-match",
        rawText: entry.raw,
        payloadHash: entry.rawHash,
        importId: input.importId,
        position: entry.position,
        candidateIds:
          decision.kind === "pending"
            ? decision.candidates.map((candidate) => candidate.sourceId)
            : [],
        detail: `reference did not resolve to a canonical source: ${entry.raw.slice(0, 80)}`,
      };
      pending.push(record);
      planned.push({ kind: "pending", path: `${PENDING_DIRECTORY}/${pendingId}.json`, record });
      entries.push({
        position: entry.position,
        action: "pending",
        pendingId,
        reason: record.reason,
      });
      continue;
    }

    const existingEdge = edges.find(
      (edge) =>
        edge.citingVersionId === input.citingVersionId &&
        edge.citedSourceId === decision.sourceId &&
        edge.relation === CITATION_RELATION.cites,
    );
    let edgeId: string;
    if (existingEdge !== undefined) {
      edgeId = existingEdge.id;
    } else {
      edgeId = counters.next("E");
      const edge: CitationEdgeRecord = {
        recordVersion: LIBRARY_RECORD_VERSION,
        id: edgeId,
        citingVersionId: input.citingVersionId,
        citedSourceId: decision.sourceId,
        relation: CITATION_RELATION.cites,
        mentionIds: [],
        provenance: { importId: input.importId, origin },
      };
      edges.push(edge);
      planned.push({ kind: "edge", path: `${EDGE_DIRECTORY}/${edgeId}.json`, record: edge });
    }

    const mentionId = counters.next("M");
    const locator = input.locatorOf?.(entry);
    const mention: CitationMentionRecord = {
      recordVersion: LIBRARY_RECORD_VERSION,
      id: mentionId,
      rawText: entry.raw,
      citingVersionId: input.citingVersionId,
      position: entry.position,
      ...(locator === undefined ? {} : { locator }),
      importId: input.importId,
      payloadHash: entry.rawHash,
      edgeId,
    };
    mentionsByInput.set(key, mention);
    planned.push({
      kind: "mention",
      path: `${MENTION_DIRECTORY}/${mentionId}.json`,
      record: mention,
    });
    entries.push({
      position: entry.position,
      action: "reused",
      sourceId: decision.sourceId,
      edgeId,
      mentionId,
    });
  }

  const importRecord: ImportRecord = {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: input.importId,
    format: input.format,
    adapterVersion: input.adapterVersion,
    inputName: input.inputName ?? "<inline>",
    payloadHash: input.payloadHash,
    entries: input.entries.length,
    ...aliasField(input.entries),
    ...resolutionField(entries, input),
    ...(input.provider === undefined ? {} : { provider: input.provider }),
    ...(input.coverage === undefined ? {} : { coverage: input.coverage }),
    admittedAt: input.ts,
  };
  planned.push({
    kind: "import",
    path: `${IMPORT_DIRECTORY}/${importRecord.id}.json`,
    record: importRecord,
  });

  return finalize({
    input,
    planned,
    entries,
    counters,
    identity: {
      importId: input.importId,
      format: input.format,
      adapterVersion: input.adapterVersion,
      payloadHash: input.payloadHash,
      policy: input.policy ?? {},
      route: "references",
      citingVersionId: input.citingVersionId,
    },
    extraCounts: {
      mentions: counters.createdCount("M"),
      edges: counters.createdCount("E"),
    },
  });
}
