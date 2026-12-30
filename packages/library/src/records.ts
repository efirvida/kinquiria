/**
 * Library record contracts — ADR-0005.
 *
 * The Library is the Tier-0 store above a research ledger: reusable
 * bibliographic identity, versions and assets, plus the reference graph. These
 * are the portable JSON records that become its authority; queries read a
 * rebuildable projection of them.
 *
 * Invariants this module encodes, so the ingestion path cannot drift from them:
 *  - An entity's `id` is a stable INTERNAL identifier. A DOI, arXiv id, ISBN or
 *    citekey is an assertion with provenance and is never the primary key.
 *  - Work, version and asset are distinct records. A preprint and its
 *    publication are related explicitly and never collapsed.
 *  - A citation mention (raw, maybe unresolved), a citation edge (resolved
 *    citing → cited, implying no support) and an evidence link (claim-level,
 *    locator-bound, M1) are separate records with separate rules.
 *  - A keyword label keeps its raw text and vocabulary; a label becomes a
 *    concept only through an explicit, attributed equivalence.
 *  - Validation collects every problem and never throws, like
 *    `validateEvent` in `@kinquiria/core`.
 */

import { validateLocator } from "@kinquiria/core";
import { isPlainObject } from "@kinquiria/core/guards";
import { type ValidationProblem, validateInternalId } from "@kinquiria/ledger";

/** The version of the record shapes below. A major change means a new value. */
export { LIBRARY_RECORD_VERSION } from "./record-version.js";

import { LIBRARY_RECORD_VERSION } from "./record-version.js";

/** External identifier schemes the library can normalize and compare. */
export const BIBLIOGRAPHIC_ID_SCHEME = {
  doi: "doi",
  arxiv: "arxiv",
  isbn: "isbn",
  issn: "issn",
  pmcid: "pmcid",
  pmid: "pmid",
  openalex: "openalex",
  orcid: "orcid",
  url: "url",
  other: "other",
} as const;

export type BibliographicIdScheme =
  (typeof BIBLIOGRAPHIC_ID_SCHEME)[keyof typeof BIBLIOGRAPHIC_ID_SCHEME];

const ALL_ID_SCHEMES: readonly string[] = Object.values(BIBLIOGRAPHIC_ID_SCHEME);

/** What kind of intellectual work a source is. A version relation refines this. */
export const WORK_KIND = {
  article: "article",
  preprint: "preprint",
  book: "book",
  chapter: "chapter",
  dataset: "dataset",
  software: "software",
  other: "other",
} as const;

export type WorkKind = (typeof WORK_KIND)[keyof typeof WORK_KIND];

/** Which concrete form of a work a version record represents. */
export const VERSION_KIND = {
  preprint: "preprint",
  /** The author's accepted manuscript: peer reviewed, not the publisher's typeset version. */
  acceptedManuscript: "accepted-manuscript",
  publication: "publication",
  correction: "correction",
  erratum: "erratum",
  datasetVersion: "dataset-version",
  other: "other",
} as const;

export type VersionKind = (typeof VERSION_KIND)[keyof typeof VERSION_KIND];

/** Explicit relations between versions. Nothing is inferred from titles or dates. */
export const VERSION_RELATION_KIND = {
  preprintOf: "preprint-of",
  versionOf: "version-of",
  corrects: "corrects",
  erratumFor: "erratum-for",
  related: "related",
} as const;

export type VersionRelationKind =
  (typeof VERSION_RELATION_KIND)[keyof typeof VERSION_RELATION_KIND];

/** Media types M2a can address with a structural locator. */
export const ASSET_MEDIA_TYPE = {
  pdf: "application/pdf",
  html: "text/html",
  jats: "application/xml",
  elsevierXml: "application/x-elsevier-fulltext+xml",
  /** GROBID's TEI rendering of a PDF: structure with page coordinates (#30, #153). */
  tei: "application/tei+xml",
  /** The low-fidelity layout reader's raw output, `pdf-layout@1`: JSON blocks, tables and figures with regions. */
  pdfLayout: "application/vnd.kinquiria.pdf-layout+json",
  /** The text read from the pictures of the pages of a scan. */
  pdfOcr: "application/vnd.kinquiria.pdf-ocr+json",
  tex: "application/x-tex",
  text: "text/plain",
  csv: "text/csv",
  json: "application/json",
  imagePng: "image/png",
  other: "application/octet-stream",
} as const;

export type AssetMediaType = (typeof ASSET_MEDIA_TYPE)[keyof typeof ASSET_MEDIA_TYPE];

/** How a person relates to a version. */
export const AUTHOR_ROLE = {
  author: "author",
  editor: "editor",
} as const;

export type AuthorRole = (typeof AUTHOR_ROLE)[keyof typeof AUTHOR_ROLE];

/** How a keyword label is bound to a concept. Only explicit, attributed binding exists. */
export const CONCEPT_EQUIVALENCE_KIND = {
  explicit: "explicit",
} as const;

export type ConceptEquivalenceKind =
  (typeof CONCEPT_EQUIVALENCE_KIND)[keyof typeof CONCEPT_EQUIVALENCE_KIND];

/** Bibliographic relation of a citation edge. Support and refutation are NOT here. */
export const CITATION_RELATION = {
  cites: "cites",
} as const;

export type CitationRelation = (typeof CITATION_RELATION)[keyof typeof CITATION_RELATION];

/** Why material stayed out of canonical state. Visible, inert, never speculative. */
export const PENDING_REASON = {
  unresolvedMention: "unresolved-mention",
  noIdentifierMatch: "no-identifier-match",
  ambiguousIdentifier: "ambiguous-identifier",
  metadataConflict: "metadata-conflict",
  authorAmbiguity: "author-ambiguity",
  keywordEquivalence: "keyword-equivalence",
  providerDisagreement: "provider-disagreement",
} as const;

export type PendingReason = (typeof PENDING_REASON)[keyof typeof PENDING_REASON];

/** The import routes. All of them pass through the same resolve/admit path. */
export const IMPORT_FORMAT = {
  bibtex: "bibtex",
  ris: "ris",
  cslJson: "csl-json",
  providerJson: "provider-json",
  providerAtom: "provider-atom",
  providerXml: "provider-xml",
  extractedReferences: "extracted-references",
} as const;

export type ImportFormat = (typeof IMPORT_FORMAT)[keyof typeof IMPORT_FORMAT];

const WORK_KINDS: readonly string[] = Object.values(WORK_KIND);
const VERSION_KINDS: readonly string[] = Object.values(VERSION_KIND);
const VERSION_RELATION_KINDS: readonly string[] = Object.values(VERSION_RELATION_KIND);
const MEDIA_TYPES: readonly string[] = Object.values(ASSET_MEDIA_TYPE);
const AUTHOR_ROLES: readonly string[] = Object.values(AUTHOR_ROLE);
const EQUIVALENCE_KINDS: readonly string[] = Object.values(CONCEPT_EQUIVALENCE_KIND);
const CITATION_RELATIONS: readonly string[] = Object.values(CITATION_RELATION);
const PENDING_REASONS: readonly string[] = Object.values(PENDING_REASON);
const IMPORT_FORMATS: readonly string[] = Object.values(IMPORT_FORMAT);

/** Where a record came from: the import that produced it and the exact origin string. */
export interface RecordProvenance {
  readonly importId: string;
  readonly origin: string;
  /** Optional per-field origin, so conflicting values can coexist with their sources. */
  readonly fieldOrigins?: Readonly<Record<string, string>>;
}

/** Bounded identifier validation, not scientific verification or provider authority. */
export const IDENTIFIER_VALIDATION_STATUS = {
  declared: "declared",
  normalized: "normalized",
  externallyVerified: "externally-verified",
} as const;

export type IdentifierValidationStatus =
  (typeof IDENTIFIER_VALIDATION_STATUS)[keyof typeof IDENTIFIER_VALIDATION_STATUS];

const IDENTIFIER_VALIDATION_STATUSES: readonly string[] = Object.values(
  IDENTIFIER_VALIDATION_STATUS,
);

/** An external identifier as an assertion with provenance, never a primary key. */
export interface BibliographicIdAssertion {
  readonly scheme: BibliographicIdScheme;
  /** The normalized value; the raw value lives in the retained import payload. */
  readonly value: string;
  readonly origin: string;
  /**
   * New admissions always record declared (raw) or normalized (local syntax /
   * checksum rules only), never externally-verified just because a provider
   * supplied it. Optional only to read legacy records; absence is not validation.
   */
  readonly validationStatus?: IdentifierValidationStatus;
  /** When the provider asserted it, ISO 8601, when known. */
  readonly retrievedAt?: string;
}

/** A documented alternative name for a person, with where it came from. */
export interface AuthorAlias {
  readonly value: string;
  readonly origin: string;
}

/**
 * One intellectual work. `id` is the library's own stable identifier; the same
 * work imported twice under different citekeys keeps one source and two
 * import-scoped aliases.
 */
export interface SourceRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly title: string;
  readonly workKind?: WorkKind;
  /** Identity scope only: an ISBN on a contribution identifies its container. */
  readonly isbnScope?: "container";
  readonly externalIds: readonly BibliographicIdAssertion[];
  /** Keyword label record ids. Labels are records, never inline strings. */
  readonly keywordLabels: readonly string[];
  /** Collection record ids. Membership is organization, not identity. */
  readonly collectionIds: readonly string[];
  readonly provenance: RecordProvenance;
}

/** Dated provider assertions, separate from bibliographic identity. */
export interface DescriptorFields {
  readonly pdfUrl?: string;
  /** Other open copies' PDF addresses, for example from OpenAlex `locations[]` (#155). */
  readonly morePdfUrls?: readonly string[];
  readonly openAccess?: boolean;
  readonly retracted?: boolean;
  readonly citations?: number;
  readonly fieldsOfStudy?: readonly string[];
  readonly subjects?: readonly string[];
  readonly language?: string;
  readonly funders?: readonly string[];
  readonly issn?: string;
  readonly sourceType?: string;
  readonly pageCount?: number;
  readonly comments?: string;
  readonly referenceDois?: readonly string[];
  readonly citedByDois?: readonly string[];
}

export const DESCRIPTOR_FIELDS = [
  "pdfUrl",
  "morePdfUrls",
  "openAccess",
  "retracted",
  "citations",
  "fieldsOfStudy",
  "subjects",
  "language",
  "funders",
  "issn",
  "sourceType",
  "pageCount",
  "comments",
  "referenceDois",
  "citedByDois",
] as const;

export interface DescriptorRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly sourceId: string;
  readonly provider: string;
  readonly importId: string;
  readonly asOf: string;
  readonly fields: DescriptorFields;
  readonly provenance: RecordProvenance;
}

/** One append-only full-text acquisition attempt, with bounded diagnostics. */
export interface AcquisitionRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly sourceId: string;
  readonly ts: string;
  readonly status: "stored" | "not_found" | "budget_exhausted" | "error";
  readonly attempts: readonly {
    readonly source: string;
    readonly url: string;
    readonly outcome: string;
    readonly detail?: string;
    /** The publisher profile that produced the attempt (ADR-0070); records written before have none. */
    readonly profile?: {
      readonly id: string;
      readonly origin: "shipped" | "user" | "project";
      readonly version: number;
    };
  }[];
  readonly versionId?: string;
  readonly assetIds?: readonly string[];
  readonly provenance: RecordProvenance;
}

/** An explicit relation between two version records. */
export interface VersionRelation {
  readonly kind: VersionRelationKind;
  readonly targetVersionId: string;
}

/** One form of a work. Preprint, publication and correction are separate records. */
export interface SourceVersionRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly sourceId: string;
  readonly versionKind: VersionKind;
  readonly title?: string;
  /** The abstract as the source declared it, when it did (#157). */
  readonly abstract?: string;
  /** The date this version declares, as declared. Normalized later, never rewritten. */
  readonly issued?: string;
  /** Additive declared bibliography; provenance identifies the retained raw entry. */
  readonly entryType?: string;
  readonly container?: string;
  readonly volume?: string;
  readonly pages?: string;
  readonly publisher?: string;
  readonly relations: readonly VersionRelation[];
  /** Asset record ids holding the exact consulted bytes. */
  readonly assetIds: readonly string[];
  readonly provenance: RecordProvenance;
}

/** The exact bytes of one version, content-addressed and hash-pinned. */
export interface AssetRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly sourceVersionId: string;
  readonly mediaType: AssetMediaType;
  /** sha256 of the exact bytes, `sha256:<64 hex>`. */
  readonly byteHash: string;
  readonly bytes?: number;
  /** Where the bytes were retrieved from, when known. */
  readonly retrievedFrom?: string;
  readonly retrievedAt?: string;
  /** For text extracted from another asset: that asset's `byteHash`. Offsets into this text mean nothing without `extractor`. */
  readonly derivedFrom?: string;
  /** Extractor name and version that produced this text, for example `jats-text@1`. */
  readonly extractor?: string;
  readonly provenance: RecordProvenance;
}

/** A person. Same display name never implies the same person. */
export interface AuthorRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly displayName: string;
  readonly familyName?: string;
  readonly givenName?: string;
  /** ORCID assertions only; validated, never inferred from the name. */
  readonly orcids: readonly BibliographicIdAssertion[];
  /** The numbers a provider gives the person. They propose that two records are one, and never decide it. */
  readonly providerIds?: readonly BibliographicIdAssertion[];
  readonly aliases: readonly AuthorAlias[];
  readonly provenance: RecordProvenance;
}

/** Where a person was affiliated on one version, as the provider stated it. Time-dependent, so it belongs to the authorship, never the person. */
export interface Affiliation {
  /** The institution name as stated. */
  readonly text: string;
  /** ROR id without the URL prefix, for example `042nb2s44`. */
  readonly ror?: string;
  /** ISO 3166-1 alpha-2 country code. */
  readonly country?: string;
}

/** The position and role of one person on one version. */
export interface AuthorshipRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly sourceVersionId: string;
  readonly authorId: string;
  /** 1-based order as declared by the source. */
  readonly position: number;
  readonly role: AuthorRole;
  readonly affiliations?: readonly Affiliation[];
  readonly provenance: RecordProvenance;
}

/** A raw keyword label exactly as a source declares it. */
export interface KeywordLabelRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly label: string;
  /** The vocabulary it came from, for example `author-keywords` or `msc2020`. */
  readonly vocabulary?: string;
  readonly provenance: RecordProvenance;
}

/** One explicit, attributed binding of a label to a concept. */
export interface ConceptEquivalence {
  readonly labelId: string;
  readonly kind: ConceptEquivalenceKind;
  readonly approvedBy: string;
}

/** A concept labels only bind to explicitly. Queries never expand synonyms silently. */
export interface ConceptRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly preferredLabel: string;
  readonly equivalences: readonly ConceptEquivalence[];
  readonly provenance: RecordProvenance;
}

/** A named grouping. Membership is neither identity nor a citation relation. */
export interface CollectionRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly provenance: RecordProvenance;
}

/**
 * One raw reference occurrence. It may stay unresolved forever; a resolved
 * mention points at an edge through the edge's `mentionIds`.
 */
export interface CitationMentionRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  /** The reference text exactly as extracted or imported. Never normalized away. */
  readonly rawText: string;
  /** The citing document version, when the mention came from a document. */
  readonly citingVersionId?: string;
  /** Position within the citing reference list or import; 0-based. */
  readonly position: number;
  /** Structural address into the citing asset, when the mention came from one. */
  readonly locator?: unknown;
  readonly importId: string;
  /** sha256 of the raw imported payload this mention came from. */
  readonly payloadHash: string;
  /**
   * The citation edge this mention resolved to, when it did. Absent means the
   * mention is unresolved; a mention never creates canonical state by itself.
   */
  readonly edgeId?: string;
}

/** A resolved bibliographic relation. It implies no support and no refutation. */
export interface CitationEdgeRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly citingVersionId: string;
  readonly citedSourceId: string;
  /** Present only when the cited version is known; never guessed. */
  readonly citedVersionId?: string;
  readonly relation: CitationRelation;
  /** The mentions that produced or later confirmed this edge. */
  readonly mentionIds: readonly string[];
  readonly provenance: RecordProvenance;
}

/** Material that did not enter canonical state, with why and with its candidates. */
export interface PendingRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly reason: PendingReason;
  readonly rawText?: string;
  readonly payloadHash: string;
  readonly importId: string;
  readonly position?: number;
  /** The version whose unresolved reference produced this pending record, when known. */
  readonly citingVersionId?: string;
  readonly candidateIds: readonly string[];
  readonly detail?: string;
  /** Exact declared-field fingerprint, independent of citekey, position and attempt. */
  readonly identityKey?: string;
  /** Candidate signal only; never authorizes promotion to canonical state. */
  readonly titleKey?: string;
}

/** A citekey exactly as one import declared it. Scoped to that import, never global. */
export interface ImportAlias {
  readonly position: number;
  readonly key: string;
  /** sha256 of the entry the alias came from, so the mapping is auditable. */
  readonly rawHash: string;
}

/** What a provider response reported. Zero is a coverage fact, not "no citations". */
export interface ImportCoverage {
  readonly returned: number;
}

/** What one entry of an import resolved to. The audit trail of the import. */
export interface ImportResolution {
  readonly position: number;
  readonly action: "admitted-new" | "reused" | "pending";
  readonly sourceId?: string;
  readonly versionId?: string;
  readonly pendingId?: string;
}

/** Retained input assertions, not canonical metadata or resolution authority. */
export interface ImportEntryRecord {
  readonly position: number;
  readonly rawText: string;
  readonly rawHash: string;
  readonly assertions: readonly BibliographicIdAssertion[];
}

/** One import attempt: what was read, by which adapter, over which bytes. */
export interface ImportRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly format: ImportFormat;
  readonly adapterVersion: string;
  readonly inputName: string;
  /** sha256 of the payload exactly as imported. */
  readonly payloadHash: string;
  readonly entries: number;
  /** Import-scoped citation keys. The same key in two imports is two aliases. */
  readonly aliases?: readonly ImportAlias[];
  /** Raw input and assertions retained append-only, including reused entries. */
  readonly entryRecords?: readonly ImportEntryRecord[];
  /** What each entry resolved to, so a reuse is auditable after the fact. */
  readonly resolutions?: readonly ImportResolution[];
  /** The provider whose recorded response this import read, when it read one. */
  readonly provider?: string;
  /** What that response returned. Absent means the route is not a provider route. */
  readonly coverage?: ImportCoverage;
  readonly admittedAt?: string;
}

// ------------------------------------------------------------------ helpers

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

const SHA256_RE = /^sha256:[0-9a-f]{64}$/;
const ORCID_RE = /^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$/;

function checkShape(
  value: unknown,
  path: string,
  check: (record: Record<string, unknown>, problems: ValidationProblem[]) => void,
): readonly ValidationProblem[] {
  if (!isPlainObject(value)) return [{ path, message: "must be an object" }];
  const problems: ValidationProblem[] = [];
  if (value.recordVersion !== LIBRARY_RECORD_VERSION) {
    problems.push({
      path: "recordVersion",
      message: `unsupported record version: expected ${LIBRARY_RECORD_VERSION}, got ${String(value.recordVersion)}`,
    });
  }
  check(value, problems);
  return problems;
}

function checkInternalId(value: unknown, path: string, problems: ValidationProblem[]): void {
  const found = validateInternalId(value);
  for (const problem of found) problems.push({ path, message: problem.message });
}

function checkNonEmptyString(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!isNonEmptyString(value)) problems.push({ path, message: "must be a non-empty string" });
}

function checkRecordIdArray(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!Array.isArray(value)) {
    problems.push({ path, message: "must be an array" });
    return;
  }
  value.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    if (typeof entry !== "string") {
      problems.push({ path: at, message: "must be a record id string" });
      return;
    }
    checkInternalId(entry, at, problems);
  });
}

function checkProvenance(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!isPlainObject(value)) {
    problems.push({ path, message: "must be an object" });
    return;
  }
  checkNonEmptyString(value.importId, `${path}.importId`, problems);
  checkNonEmptyString(value.origin, `${path}.origin`, problems);
  if (value.fieldOrigins !== undefined) {
    if (!isPlainObject(value.fieldOrigins)) {
      problems.push({ path: `${path}.fieldOrigins`, message: "must be an object" });
    } else {
      for (const [field, origin] of Object.entries(value.fieldOrigins)) {
        checkNonEmptyString(origin, `${path}.fieldOrigins.${field}`, problems);
      }
    }
  }
}

function checkIdAssertions(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
  options: { readonly schemes?: readonly string[]; readonly schemeMessage?: string } = {},
): void {
  if (!Array.isArray(value)) {
    problems.push({ path, message: "must be an array" });
    return;
  }
  value.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(entry)) {
      problems.push({ path: at, message: "must be an object" });
      return;
    }
    const schemes = options.schemes ?? ALL_ID_SCHEMES;
    if (!schemes.includes(String(entry.scheme))) {
      problems.push({
        path: `${at}.scheme`,
        message: options.schemeMessage ?? "unknown identifier scheme",
      });
    }
    checkNonEmptyString(entry.value, `${at}.value`, problems);
    checkNonEmptyString(entry.origin, `${at}.origin`, problems);
    if (
      entry.validationStatus !== undefined &&
      !IDENTIFIER_VALIDATION_STATUSES.includes(String(entry.validationStatus))
    ) {
      problems.push({
        path: `${at}.validationStatus`,
        message: "unknown identifier validation status",
      });
    }
    if (entry.retrievedAt !== undefined) {
      checkNonEmptyString(entry.retrievedAt, `${at}.retrievedAt`, problems);
    }
  });
}

function checkLocator(value: unknown, path: string, problems: ValidationProblem[]): void {
  for (const problem of validateLocator(value)) {
    const suffix = problem.path === "$" ? "" : `.${problem.path.replace(/^\$\./, "")}`;
    problems.push({ path: `${path}${suffix}`, message: problem.message });
  }
}

// --------------------------------------------------------------- validators

/** Validate a bounded provider descriptor without accepting identity fields. */
export function validateDescriptorRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.sourceId, "sourceId", problems);
    checkInternalId(record.importId, "importId", problems);
    if (typeof record.id === "string" && !/^D-\d{4,}$/.test(record.id)) {
      problems.push({ path: "id", message: "must be a D-nnnn id" });
    }
    checkNonEmptyString(record.provider, "provider", problems);
    checkNonEmptyString(record.asOf, "asOf", problems);
    checkProvenance(record.provenance, "provenance", problems);
    if (!isPlainObject(record.fields)) {
      problems.push({ path: "fields", message: "must be an object" });
      return;
    }
    const checkString = (entry: unknown, path: string) => {
      if (typeof entry !== "string" || entry.length > 2000) {
        problems.push({ path, message: "must be a string of at most 2000 characters" });
      }
    };
    for (const [field, entry] of Object.entries(record.fields)) {
      const path = `fields.${field}`;
      if (!(DESCRIPTOR_FIELDS as readonly string[]).includes(field)) {
        problems.push({ path, message: "unknown descriptor field" });
      } else if (field === "openAccess" || field === "retracted") {
        if (typeof entry !== "boolean") problems.push({ path, message: "must be a boolean" });
      } else if (field === "citations" || field === "pageCount") {
        if (!isNonNegativeInteger(entry)) {
          problems.push({ path, message: "must be a non-negative integer" });
        }
      } else if (
        [
          "fieldsOfStudy",
          "subjects",
          "funders",
          "referenceDois",
          "citedByDois",
          "morePdfUrls",
        ].includes(field)
      ) {
        const doi = field === "referenceDois" || field === "citedByDois";
        const limit = doi ? 1000 : 200;
        if (!Array.isArray(entry) || entry.length > limit) {
          problems.push({ path, message: `must be a list of at most ${limit} strings` });
        }
        if (Array.isArray(entry))
          entry.forEach((item, index) => {
            const at = `${path}[${index}]`;
            checkString(item, at);
            if (
              doi &&
              (typeof item !== "string" ||
                item !== item.toLowerCase() ||
                !/^10\.\d{4,9}\/\S+$/.test(item))
            ) {
              problems.push({ path: at, message: "must be a lowercase DOI" });
            }
          });
      } else {
        checkString(entry, path);
      }
    }
  });
}

/** Validate acquisition facts; transaction serialization adds only canonicalHash. */
export function validateAcquisitionRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    const keys = (object: Record<string, unknown>, allowed: readonly string[], prefix = "") => {
      for (const key of Object.keys(object)) {
        if (!allowed.includes(key))
          problems.push({ path: `${prefix}${key}`, message: "unknown key" });
      }
    };
    const text = (entry: unknown, path: string) => {
      if (typeof entry !== "string" || entry.length > 2000) {
        problems.push({ path, message: "must be a string of at most 2000 characters" });
      }
    };
    const id = (entry: unknown, prefix: string, path: string) => {
      if (typeof entry !== "string" || !new RegExp(`^${prefix}-\\d{4,}$`).test(entry)) {
        problems.push({ path, message: `must be a ${prefix}-nnnn id` });
      }
    };
    keys(record, [
      "recordVersion",
      "id",
      "sourceId",
      "ts",
      "status",
      "attempts",
      "versionId",
      "assetIds",
      "provenance",
      "canonicalHash",
    ]);
    id(record.id, "Z", "id");
    id(record.sourceId, "S", "sourceId");
    text(record.ts, "ts");
    checkNonEmptyString(record.ts, "ts", problems);
    if (!["stored", "not_found", "budget_exhausted", "error"].includes(String(record.status))) {
      problems.push({ path: "status", message: "unknown acquisition status" });
    }
    if (record.versionId !== undefined) id(record.versionId, "V", "versionId");
    if (record.assetIds !== undefined) {
      if (!Array.isArray(record.assetIds))
        problems.push({ path: "assetIds", message: "must be an array" });
      else
        record.assetIds.forEach((entry, index) => {
          id(entry, "A", `assetIds[${index}]`);
        });
    }
    checkProvenance(record.provenance, "provenance", problems);
    if (isPlainObject(record.provenance)) {
      keys(record.provenance, ["importId", "origin", "fieldOrigins"], "provenance.");
      text(record.provenance.importId, "provenance.importId");
      text(record.provenance.origin, "provenance.origin");
      if (isPlainObject(record.provenance.fieldOrigins)) {
        for (const [key, origin] of Object.entries(record.provenance.fieldOrigins))
          text(origin, `provenance.fieldOrigins.${key}`);
      }
    }
    if (!Array.isArray(record.attempts)) {
      problems.push({ path: "attempts", message: "must be an array" });
    } else {
      if (record.attempts.length > 30)
        problems.push({ path: "attempts", message: "must contain at most 30 attempts" });
      record.attempts.forEach((attempt, index) => {
        const path = `attempts[${index}]`;
        if (!isPlainObject(attempt)) {
          problems.push({ path, message: "must be an object" });
          return;
        }
        keys(attempt, ["source", "url", "outcome", "detail", "profile"], `${path}.`);
        if (attempt.profile !== undefined) {
          const profile = attempt.profile;
          if (!isPlainObject(profile)) {
            problems.push({ path: `${path}.profile`, message: "must be an object" });
          } else {
            keys(profile, ["id", "origin", "version"], `${path}.profile.`);
            text(profile.id, `${path}.profile.id`);
            if (!["shipped", "user", "project"].includes(String(profile.origin)))
              problems.push({ path: `${path}.profile.origin`, message: "unknown profile origin" });
            if (!Number.isInteger(profile.version))
              problems.push({ path: `${path}.profile.version`, message: "must be a whole number" });
          }
        }
        for (const field of ["source", "url", "outcome"]) text(attempt[field], `${path}.${field}`);
        if (attempt.detail !== undefined) text(attempt.detail, `${path}.detail`);
        if (typeof attempt.url === "string" && /[?#]/.test(attempt.url)) {
          problems.push({
            path: `${path}.url`,
            message: "must not contain a query string or fragment",
          });
        }
      });
    }
  });
}

/** Validate a `Source`. Empty array means well-formed. */
export function validateSourceRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkNonEmptyString(record.title, "title", problems);
    if (record.workKind !== undefined && !WORK_KINDS.includes(String(record.workKind))) {
      problems.push({ path: "workKind", message: "unknown work kind" });
    }
    if (record.isbnScope !== undefined && record.isbnScope !== "container") {
      problems.push({ path: "isbnScope", message: "unknown ISBN scope" });
    }
    checkIdAssertions(record.externalIds, "externalIds", problems);
    checkRecordIdArray(record.keywordLabels, "keywordLabels", problems);
    checkRecordIdArray(record.collectionIds, "collectionIds", problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** Validate a `SourceVersion`. */
export function validateSourceVersionRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.sourceId, "sourceId", problems);
    if (!VERSION_KINDS.includes(String(record.versionKind))) {
      problems.push({ path: "versionKind", message: "unknown version kind" });
    }
    if (record.title !== undefined) checkNonEmptyString(record.title, "title", problems);
    if (record.abstract !== undefined) checkNonEmptyString(record.abstract, "abstract", problems);
    if (record.issued !== undefined) checkNonEmptyString(record.issued, "issued", problems);
    for (const field of ["entryType", "container", "volume", "pages", "publisher"]) {
      if (record[field] !== undefined) checkNonEmptyString(record[field], field, problems);
    }
    if (!Array.isArray(record.relations)) {
      problems.push({ path: "relations", message: "must be an array" });
    } else {
      record.relations.forEach((relation, index) => {
        const at = `relations[${index}]`;
        if (!isPlainObject(relation)) {
          problems.push({ path: at, message: "must be an object" });
          return;
        }
        if (!VERSION_RELATION_KINDS.includes(String(relation.kind))) {
          problems.push({ path: `${at}.kind`, message: "unknown version relation kind" });
        }
        checkInternalId(relation.targetVersionId, `${at}.targetVersionId`, problems);
        if (relation.targetVersionId === record.id) {
          problems.push({
            path: `${at}.targetVersionId`,
            message: "a version relation cannot target the version itself",
          });
        }
      });
    }
    checkRecordIdArray(record.assetIds, "assetIds", problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** Validate an `Asset`. */
export function validateAssetRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.sourceVersionId, "sourceVersionId", problems);
    if (!MEDIA_TYPES.includes(String(record.mediaType))) {
      problems.push({ path: "mediaType", message: "unknown media type" });
    }
    if (typeof record.byteHash !== "string" || !SHA256_RE.test(record.byteHash)) {
      problems.push({
        path: "byteHash",
        message: "must be a sha256 hash of the exact consulted bytes",
      });
    }
    if (record.bytes !== undefined && !isNonNegativeInteger(record.bytes)) {
      problems.push({ path: "bytes", message: "must be a non-negative integer" });
    }
    if (record.retrievedFrom !== undefined) {
      checkNonEmptyString(record.retrievedFrom, "retrievedFrom", problems);
    }
    if (record.retrievedAt !== undefined) {
      checkNonEmptyString(record.retrievedAt, "retrievedAt", problems);
    }
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** Validate an `Author`. */
export function validateAuthorRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkNonEmptyString(record.displayName, "displayName", problems);
    if (record.familyName !== undefined) {
      checkNonEmptyString(record.familyName, "familyName", problems);
    }
    if (record.givenName !== undefined)
      checkNonEmptyString(record.givenName, "givenName", problems);
    if (!Array.isArray(record.orcids)) {
      problems.push({ path: "orcids", message: "must be an array" });
    } else {
      checkIdAssertions(record.orcids, "orcids", problems, {
        schemes: [BIBLIOGRAPHIC_ID_SCHEME.orcid],
        schemeMessage: "must be the orcid scheme",
      });
      record.orcids.forEach((entry, index) => {
        if (!isPlainObject(entry)) return;
        if (entry.scheme !== BIBLIOGRAPHIC_ID_SCHEME.orcid) return;
        if (typeof entry.value === "string" && !ORCID_RE.test(entry.value)) {
          problems.push({
            path: `orcids[${index}].value`,
            message: "must be a canonical ORCID identifier",
          });
        }
      });
    }
    if (record.providerIds !== undefined)
      checkIdAssertions(record.providerIds, "providerIds", problems, {
        schemes: [BIBLIOGRAPHIC_ID_SCHEME.openalex],
        schemeMessage: "must be the openalex scheme",
      });
    if (!Array.isArray(record.aliases)) {
      problems.push({ path: "aliases", message: "must be an array" });
    } else {
      record.aliases.forEach((alias, index) => {
        const at = `aliases[${index}]`;
        if (!isPlainObject(alias)) {
          problems.push({ path: at, message: "must be an object" });
          return;
        }
        checkNonEmptyString(alias.value, `${at}.value`, problems);
        checkNonEmptyString(alias.origin, `${at}.origin`, problems);
      });
    }
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** Validate an `Authorship`. */
export function validateAuthorshipRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.sourceVersionId, "sourceVersionId", problems);
    checkInternalId(record.authorId, "authorId", problems);
    if (
      typeof record.position !== "number" ||
      !Number.isInteger(record.position) ||
      record.position < 1
    ) {
      problems.push({ path: "position", message: "must be a positive integer" });
    }
    if (!AUTHOR_ROLES.includes(String(record.role))) {
      problems.push({ path: "role", message: "unknown authorship role" });
    }
    if (record.affiliations !== undefined) {
      if (!Array.isArray(record.affiliations)) {
        problems.push({ path: "affiliations", message: "must be an array" });
      } else {
        record.affiliations.forEach((item: unknown, index: number) => {
          const at = `affiliations[${index}]`;
          const a = (typeof item === "object" && item !== null ? item : {}) as Record<
            string,
            unknown
          >;
          if (typeof a.text !== "string" || a.text.trim() === "") {
            problems.push({
              path: `${at}.text`,
              message: "must be the institution name as stated",
            });
          }
          if (
            a.ror !== undefined &&
            (typeof a.ror !== "string" || !/^0[a-z0-9]{6}[0-9]{2}$/.test(a.ror))
          ) {
            problems.push({
              path: `${at}.ror`,
              message: "must be a ROR id without the URL prefix",
            });
          }
          if (
            a.country !== undefined &&
            (typeof a.country !== "string" || !/^[A-Z]{2}$/.test(a.country))
          ) {
            problems.push({
              path: `${at}.country`,
              message: "must be a two-letter ISO country code",
            });
          }
        });
      }
    }
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** Validate a `KeywordLabel`. */
export function validateKeywordLabelRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkNonEmptyString(record.label, "label", problems);
    if (record.vocabulary !== undefined) {
      checkNonEmptyString(record.vocabulary, "vocabulary", problems);
    }
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** Validate a `Concept`. */
export function validateConceptRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkNonEmptyString(record.preferredLabel, "preferredLabel", problems);
    if (!Array.isArray(record.equivalences)) {
      problems.push({ path: "equivalences", message: "must be an array" });
    } else {
      record.equivalences.forEach((equivalence, index) => {
        const at = `equivalences[${index}]`;
        if (!isPlainObject(equivalence)) {
          problems.push({ path: at, message: "must be an object" });
          return;
        }
        checkInternalId(equivalence.labelId, `${at}.labelId`, problems);
        if (!EQUIVALENCE_KINDS.includes(String(equivalence.kind))) {
          problems.push({ path: `${at}.kind`, message: "unknown equivalence kind" });
        }
        checkNonEmptyString(equivalence.approvedBy, `${at}.approvedBy`, problems);
      });
    }
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** Validate a `Collection`. */
export function validateCollectionRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkNonEmptyString(record.name, "name", problems);
    if (record.description !== undefined) {
      checkNonEmptyString(record.description, "description", problems);
    }
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** Validate a `CitationMention`. */
export function validateCitationMentionRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkNonEmptyString(record.rawText, "rawText", problems);
    if (record.citingVersionId !== undefined) {
      checkInternalId(record.citingVersionId, "citingVersionId", problems);
    }
    if (!isNonNegativeInteger(record.position)) {
      problems.push({ path: "position", message: "must be a non-negative integer" });
    }
    if (record.locator !== undefined) checkLocator(record.locator, "locator", problems);
    checkInternalId(record.importId, "importId", problems);
    if (typeof record.payloadHash !== "string" || !SHA256_RE.test(record.payloadHash)) {
      problems.push({ path: "payloadHash", message: "must be a sha256 hash" });
    }
    if (record.edgeId !== undefined) checkInternalId(record.edgeId, "edgeId", problems);
  });
}

/** Validate a `CitationEdge`. */
export function validateCitationEdgeRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.citingVersionId, "citingVersionId", problems);
    checkNonEmptyString(record.citedSourceId, "citedSourceId", problems);
    if (record.citedVersionId !== undefined) {
      if (isNonEmptyString(record.citedVersionId)) {
        checkInternalId(record.citedVersionId, "citedVersionId", problems);
      } else {
        problems.push({
          path: "citedVersionId",
          message: "must be a non-empty string when present",
        });
      }
    }
    if (!CITATION_RELATIONS.includes(String(record.relation))) {
      problems.push({ path: "relation", message: "unknown citation relation" });
    }
    checkRecordIdArray(record.mentionIds, "mentionIds", problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** Validate a `PendingRecord`. */
export function validatePendingRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    if (!PENDING_REASONS.includes(String(record.reason))) {
      problems.push({ path: "reason", message: "unknown pending reason" });
    }
    if (record.rawText !== undefined) checkNonEmptyString(record.rawText, "rawText", problems);
    if (typeof record.payloadHash !== "string" || !SHA256_RE.test(record.payloadHash)) {
      problems.push({ path: "payloadHash", message: "must be a sha256 hash" });
    }
    checkInternalId(record.importId, "importId", problems);
    if (record.position !== undefined && !isNonNegativeInteger(record.position)) {
      problems.push({ path: "position", message: "must be a non-negative integer" });
    }
    if (record.citingVersionId !== undefined) {
      checkInternalId(record.citingVersionId, "citingVersionId", problems);
    }
    for (const field of ["identityKey", "titleKey"] as const) {
      if (record[field] !== undefined) checkNonEmptyString(record[field], field, problems);
    }
    checkRecordIdArray(record.candidateIds, "candidateIds", problems);
    if (record.detail !== undefined) checkNonEmptyString(record.detail, "detail", problems);
  });
}

/** Validate an `ImportRecord`. */
export function validateImportRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    if (!IMPORT_FORMATS.includes(String(record.format))) {
      problems.push({ path: "format", message: "unknown import format" });
    }
    checkNonEmptyString(record.adapterVersion, "adapterVersion", problems);
    checkNonEmptyString(record.inputName, "inputName", problems);
    if (typeof record.payloadHash !== "string" || !SHA256_RE.test(record.payloadHash)) {
      problems.push({ path: "payloadHash", message: "must be a sha256 hash" });
    }
    if (!isNonNegativeInteger(record.entries)) {
      problems.push({ path: "entries", message: "must be a non-negative integer" });
    }
    if (record.aliases !== undefined) {
      if (!Array.isArray(record.aliases)) {
        problems.push({ path: "aliases", message: "must be an array" });
      } else {
        record.aliases.forEach((alias, index) => {
          const at = `aliases[${index}]`;
          if (!isPlainObject(alias)) {
            problems.push({ path: at, message: "must be an object" });
            return;
          }
          if (!isNonNegativeInteger(alias.position)) {
            problems.push({ path: `${at}.position`, message: "must be a non-negative integer" });
          }
          checkNonEmptyString(alias.key, `${at}.key`, problems);
          if (typeof alias.rawHash !== "string" || !SHA256_RE.test(alias.rawHash)) {
            problems.push({ path: `${at}.rawHash`, message: "must be a sha256 hash" });
          }
        });
      }
    }
    if (record.entryRecords !== undefined) {
      if (!Array.isArray(record.entryRecords)) {
        problems.push({ path: "entryRecords", message: "must be an array" });
      } else {
        record.entryRecords.forEach((entry, index) => {
          const at = `entryRecords[${index}]`;
          if (!isPlainObject(entry)) {
            problems.push({ path: at, message: "must be an object" });
            return;
          }
          if (!isNonNegativeInteger(entry.position)) {
            problems.push({ path: `${at}.position`, message: "must be a non-negative integer" });
          }
          checkNonEmptyString(entry.rawText, `${at}.rawText`, problems);
          if (typeof entry.rawHash !== "string" || !SHA256_RE.test(entry.rawHash)) {
            problems.push({ path: `${at}.rawHash`, message: "must be a sha256 hash" });
          }
          checkIdAssertions(entry.assertions, `${at}.assertions`, problems);
        });
      }
    }
    if (record.resolutions !== undefined) {
      if (!Array.isArray(record.resolutions)) {
        problems.push({ path: "resolutions", message: "must be an array" });
      } else {
        record.resolutions.forEach((resolution, index) => {
          const at = `resolutions[${index}]`;
          if (!isPlainObject(resolution)) {
            problems.push({ path: at, message: "must be an object" });
            return;
          }
          if (!isNonNegativeInteger(resolution.position)) {
            problems.push({ path: `${at}.position`, message: "must be a non-negative integer" });
          }
          if (!["admitted-new", "reused", "pending"].includes(String(resolution.action))) {
            problems.push({ path: `${at}.action`, message: "unknown resolution action" });
          }
          if (resolution.sourceId !== undefined) {
            checkInternalId(resolution.sourceId, `${at}.sourceId`, problems);
          }
          if (resolution.versionId !== undefined) {
            checkInternalId(resolution.versionId, `${at}.versionId`, problems);
          }
          if (resolution.pendingId !== undefined) {
            checkInternalId(resolution.pendingId, `${at}.pendingId`, problems);
          }
        });
      }
    }
    if (record.provider !== undefined) {
      checkNonEmptyString(record.provider, "provider", problems);
    }
    if (record.coverage !== undefined) {
      if (!isPlainObject(record.coverage)) {
        problems.push({ path: "coverage", message: "must be an object" });
      } else if (!isNonNegativeInteger(record.coverage.returned)) {
        problems.push({ path: "coverage.returned", message: "must be a non-negative integer" });
      }
    }
    if (record.admittedAt !== undefined) {
      checkNonEmptyString(record.admittedAt, "admittedAt", problems);
    }
  });
}

/** Abstention routes every taxonomy carries (#174, epic #162): never removable or redefinable. */
export const RESERVED_THEMES = Object.freeze([
  {
    id: "none",
    label: "None of the themes",
    definition: "The work belongs to none of the defined themes.",
  },
  {
    id: "other",
    label: "Other",
    definition: "The work belongs to a theme this taxonomy does not define.",
  },
  {
    id: "unclear",
    label: "Unclear",
    definition: "The available information is not enough to choose a theme.",
  },
] as const);
export const RESERVED_THEME_IDS: readonly string[] = RESERVED_THEMES.map((t) => t.id);
export const TAXONOMY_MAX_DEPTH = 6;
export const TAXONOMY_MAX_THEMES = 500;

export interface TaxonomyTheme {
  readonly id: string;
  readonly label: string;
  readonly definition: string;
  readonly includes: readonly string[];
  readonly excludes: readonly string[];
  readonly parentId?: string;
}

export interface TaxonomyOrigin {
  readonly kind: "person" | "agent" | "vocabulary";
  /** For `vocabulary`: the controlled vocabulary, for example `openalex-topics` or `msc2020`. */
  readonly vocabulary?: string;
  readonly vocabularyVersion?: string;
}

/** One version of a taxonomy. A change is a new version; a version is never edited. */
export interface TaxonomyRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  /** Stable name across versions, for example `fem-topics`. */
  readonly taxonomyId: string;
  readonly version: number;
  readonly themes: readonly TaxonomyTheme[];
  readonly origin: TaxonomyOrigin;
  readonly proposedBy: string;
  readonly ts: string;
  readonly provenance: RecordProvenance;
}

/** A person's approval of one taxonomy version; separate so the version itself stays unchanged. */
export interface TaxonomyApprovalRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly taxonomyVersionId: string;
  readonly approvedBy: string;
  readonly ts: string;
  readonly provenance: RecordProvenance;
}

const THEME_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const TAXONOMY_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

function checkStringList(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!Array.isArray(value)) {
    problems.push({ path, message: "must be an array of strings" });
    return;
  }
  value.forEach((entry, index) => {
    if (!isNonEmptyString(entry))
      problems.push({ path: `${path}[${index}]`, message: "must be a non-empty string" });
  });
}

/**
 * Check a theme list: shapes, unique ids, known parents, no cycles, bounded depth, and the
 * reserved routes present exactly as defined. Collects every problem.
 */
export function validateTaxonomyThemes(
  value: unknown,
  path = "themes",
): readonly ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!Array.isArray(value)) return [{ path, message: "must be an array" }];
  if (value.length > TAXONOMY_MAX_THEMES)
    problems.push({ path, message: `must have at most ${TAXONOMY_MAX_THEMES} themes` });
  const byId = new Map<string, Record<string, unknown>>();
  value.forEach((theme, index) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(theme)) {
      problems.push({ path: at, message: "must be an object" });
      return;
    }
    if (typeof theme.id !== "string" || !THEME_ID_RE.test(theme.id))
      problems.push({ path: `${at}.id`, message: "must be a lowercase theme id" });
    else if (byId.has(theme.id))
      problems.push({ path: `${at}.id`, message: `duplicate theme id ${theme.id}` });
    else byId.set(theme.id, theme);
    checkNonEmptyString(theme.label, `${at}.label`, problems);
    checkNonEmptyString(theme.definition, `${at}.definition`, problems);
    checkStringList(theme.includes, `${at}.includes`, problems);
    checkStringList(theme.excludes, `${at}.excludes`, problems);
    if (theme.parentId !== undefined && typeof theme.parentId !== "string")
      problems.push({ path: `${at}.parentId`, message: "must be a theme id" });
  });
  for (const reserved of RESERVED_THEMES) {
    const found = byId.get(reserved.id);
    if (
      found === undefined ||
      found.label !== reserved.label ||
      found.definition !== reserved.definition ||
      found.parentId !== undefined
    )
      problems.push({
        path,
        message: `reserved route ${reserved.id} must be present exactly as defined`,
      });
  }
  for (const [id, theme] of byId) {
    const parent = theme.parentId;
    if (typeof parent !== "string") continue;
    if (RESERVED_THEME_IDS.includes(id))
      problems.push({ path, message: `reserved route ${id} cannot have a parent` });
    if (!byId.has(parent)) {
      problems.push({ path, message: `theme ${id} has unknown parent ${parent}` });
      continue;
    }
    let depth = 1;
    let current: string | undefined = parent;
    const seen = new Set([id]);
    while (current !== undefined) {
      if (seen.has(current)) {
        problems.push({ path, message: `theme ${id} is in a parent cycle` });
        break;
      }
      seen.add(current);
      depth++;
      const next: unknown = byId.get(current)?.parentId;
      current = typeof next === "string" && byId.has(next) ? next : undefined;
    }
    if (depth > TAXONOMY_MAX_DEPTH)
      problems.push({
        path,
        message: `theme ${id} exceeds the maximum depth ${TAXONOMY_MAX_DEPTH}`,
      });
  }
  return problems;
}

export function validateTaxonomyRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    if (typeof record.taxonomyId !== "string" || !TAXONOMY_ID_RE.test(record.taxonomyId))
      problems.push({ path: "taxonomyId", message: "must be a lowercase taxonomy id" });
    if (!isNonNegativeInteger(record.version) || record.version < 1)
      problems.push({ path: "version", message: "must be a positive integer" });
    problems.push(...validateTaxonomyThemes(record.themes));
    const origin = record.origin;
    if (!isPlainObject(origin) || !["person", "agent", "vocabulary"].includes(String(origin.kind)))
      problems.push({ path: "origin.kind", message: "must be person, agent or vocabulary" });
    else if (origin.kind === "vocabulary")
      checkNonEmptyString(origin.vocabulary, "origin.vocabulary", problems);
    checkNonEmptyString(record.proposedBy, "proposedBy", problems);
    if (typeof record.ts !== "string" || Number.isNaN(Date.parse(record.ts)))
      problems.push({ path: "ts", message: "must be an ISO timestamp" });
    checkProvenance(record.provenance, "provenance", problems);
  });
}

export function validateTaxonomyApprovalRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.taxonomyVersionId, "taxonomyVersionId", problems);
    checkNonEmptyString(record.approvedBy, "approvedBy", problems);
    if (typeof record.ts !== "string" || Number.isNaN(Date.parse(record.ts)))
      problems.push({ path: "ts", message: "must be an ISO timestamp" });
    checkProvenance(record.provenance, "provenance", problems);
  });
}

// ---- Curation decisions (#156, #157). Each is a separate, append-only record; none edits another.

function checkTs(value: unknown, problems: ValidationProblem[]): void {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
    problems.push({ path: "ts", message: "must be an ISO timestamp" });
}

/** A person undoes a concept binding, wholly or for some labels (#157). */
export interface ConceptDecisionRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly conceptId: string;
  /** Labels removed from the concept; absent means the whole binding is undone. */
  readonly labelIds?: readonly string[];
  readonly approvedBy: string;
  readonly ts: string;
  readonly provenance: RecordProvenance;
}

export function validateConceptDecisionRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.conceptId, "conceptId", problems);
    if (record.labelIds !== undefined) checkRecordIdArray(record.labelIds, "labelIds", problems);
    checkNonEmptyString(record.approvedBy, "approvedBy", problems);
    checkTs(record.ts, problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}

export interface EquivalenceOrigin {
  readonly kind: "vocabulary" | "agent" | "candidate";
  readonly vocabulary?: string;
  readonly procedure?: string;
}

/** A proposed equivalence between labels, pending until a person decides (#157). */
export interface EquivalenceProposalRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly preferredLabel: string;
  readonly labelIds: readonly string[];
  readonly origin: EquivalenceOrigin;
  readonly proposedBy: string;
  readonly ts: string;
  readonly provenance: RecordProvenance;
}

export function validateEquivalenceProposalRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkNonEmptyString(record.preferredLabel, "preferredLabel", problems);
    checkRecordIdArray(record.labelIds, "labelIds", problems);
    if (Array.isArray(record.labelIds) && record.labelIds.length < 2)
      problems.push({ path: "labelIds", message: "an equivalence needs at least two labels" });
    const origin = record.origin;
    if (
      !isPlainObject(origin) ||
      !["vocabulary", "agent", "candidate"].includes(String(origin.kind))
    )
      problems.push({ path: "origin.kind", message: "must be vocabulary, agent or candidate" });
    else if (origin.kind === "vocabulary")
      checkNonEmptyString(origin.vocabulary, "origin.vocabulary", problems);
    checkNonEmptyString(record.proposedBy, "proposedBy", problems);
    checkTs(record.ts, problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}

export interface EquivalenceDecisionRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly proposalId: string;
  readonly decision: "accepted" | "rejected";
  /** For `accepted`: the concept the binding produced. */
  readonly conceptId?: string;
  readonly approvedBy: string;
  readonly ts: string;
  readonly provenance: RecordProvenance;
}

export function validateEquivalenceDecisionRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.proposalId, "proposalId", problems);
    if (record.decision !== "accepted" && record.decision !== "rejected")
      problems.push({ path: "decision", message: "must be accepted or rejected" });
    if (record.decision === "accepted") checkInternalId(record.conceptId, "conceptId", problems);
    checkNonEmptyString(record.approvedBy, "approvedBy", problems);
    checkTs(record.ts, problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/**
 * A person's decision about a group of author records, two or more. The latest decision for the same group is in force
 * (#156); `undecided` takes it back, and the records wait for a decision again.
 */
export interface AuthorDecisionRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  /** The records, sorted. */
  readonly authorIds: readonly string[];
  readonly decision: "same-person" | "different-people" | "undecided";
  readonly approvedBy: string;
  readonly ts: string;
  readonly provenance: RecordProvenance;
}

export function validateAuthorDecisionRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkRecordIdArray(record.authorIds, "authorIds", problems);
    if (
      !Array.isArray(record.authorIds) ||
      record.authorIds.length < 2 ||
      new Set(record.authorIds).size !== record.authorIds.length
    )
      problems.push({ path: "authorIds", message: "must be two or more different author ids" });
    if (!["same-person", "different-people", "undecided"].includes(String(record.decision)))
      problems.push({
        path: "decision",
        message: "must be same-person, different-people or undecided",
      });
    checkNonEmptyString(record.approvedBy, "approvedBy", problems);
    checkTs(record.ts, problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** A documented alias of an author, with where it came from (#156). */
export interface AuthorAliasRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly authorId: string;
  readonly value: string;
  /** For example `orcid:0000-0002-1825-0097`. */
  readonly origin: string;
  readonly ts: string;
  readonly provenance: RecordProvenance;
}

export function validateAuthorAliasRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.authorId, "authorId", problems);
    checkNonEmptyString(record.value, "value", problems);
    checkNonEmptyString(record.origin, "origin", problems);
    checkTs(record.ts, problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}

export interface AffiliationCandidate {
  /** ROR id without the URL prefix. */
  readonly ror: string;
  readonly name: string;
  readonly country?: string;
  readonly score?: number;
  /** The ROR API's own `chosen` flag; a hint, never a decision. */
  readonly chosen?: boolean;
}

/** ROR candidates for a free-text affiliation, pending a person's decision (#156). */
export interface AffiliationProposalRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly text: string;
  readonly candidates: readonly AffiliationCandidate[];
  readonly ts: string;
  readonly provenance: RecordProvenance;
}

const ROR_RE = /^0[a-z0-9]{6}[0-9]{2}$/;

export function validateAffiliationProposalRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkNonEmptyString(record.text, "text", problems);
    if (!Array.isArray(record.candidates))
      problems.push({ path: "candidates", message: "must be an array" });
    else
      record.candidates.forEach((c, i) => {
        if (!isPlainObject(c) || typeof c.ror !== "string" || !ROR_RE.test(c.ror))
          problems.push({
            path: `candidates[${i}].ror`,
            message: "must be a ROR id without the URL prefix",
          });
        if (!isPlainObject(c) || !isNonEmptyString(c.name))
          problems.push({ path: `candidates[${i}].name`, message: "must be a non-empty string" });
      });
    checkTs(record.ts, problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}

/** A person maps a free-text affiliation to one ROR organisation, or to none. */
export interface AffiliationDecisionRecord {
  readonly recordVersion: typeof LIBRARY_RECORD_VERSION;
  readonly id: string;
  readonly proposalId: string;
  readonly text: string;
  readonly ror: string | null;
  readonly name?: string;
  readonly country?: string;
  readonly approvedBy: string;
  readonly ts: string;
  readonly provenance: RecordProvenance;
}

export function validateAffiliationDecisionRecord(value: unknown): readonly ValidationProblem[] {
  return checkShape(value, "", (record, problems) => {
    checkInternalId(record.id, "id", problems);
    checkInternalId(record.proposalId, "proposalId", problems);
    checkNonEmptyString(record.text, "text", problems);
    if (record.ror !== null && (typeof record.ror !== "string" || !ROR_RE.test(record.ror)))
      problems.push({ path: "ror", message: "must be a ROR id or null" });
    checkNonEmptyString(record.approvedBy, "approvedBy", problems);
    checkTs(record.ts, problems);
    checkProvenance(record.provenance, "provenance", problems);
  });
}
