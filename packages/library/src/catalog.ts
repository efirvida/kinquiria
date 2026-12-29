/**
 * Catalog — ADR-0005.
 *
 * The catalog is a read-only projection of the committed library files. Queries
 * answer from that projection: no paper, no prose and no re-parsing per query.
 * It is rebuildable — opening the same library twice yields the same snapshot —
 * and a file that cannot be read is reported without hiding the rest.
 *
 * It is deliberately not an authority: nothing here writes, and a projection
 * that disagrees with the files is a bug in the projection.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { type TreeMark, treeMark, unchanged } from "@kinquiria/core/tree-watch";
import {
  canonicalJson,
  FileLedger,
  type IdentityEvent,
  type JoinInForce,
  joinsInForce,
  mergesInForce,
  orderedIdentityEvents,
  validateIdentityEvent,
} from "@kinquiria/ledger";
import type { LibraryState } from "./admission.js";
import {
  CITATION_COUNT_DIRECTORY,
  type CitationCountRecord,
  countDescriptors,
  validateCitationCountRecord,
} from "./citation-counts.js";
import { DOI_MATCH_DIRECTORY, type DoiMatchRecord, validateDoiMatchRecord } from "./doi-matches.js";
import {
  ENRICHMENT_DIRECTORY,
  type EnrichmentRecord,
  foldEnrichments,
  validateEnrichmentRecord,
} from "./enrichments.js";
import {
  EXCLUSION_DIRECTORY,
  type ExclusionRecord,
  foldExclusions,
  orderedExclusions,
  validateExclusionRecord,
} from "./exclusions.js";
import { grouped } from "./grouped.js";
import { foldMerges } from "./merges.js";
import { normalizeIdentifier, personNameKey, titleKey } from "./normalize.js";
import {
  type AcquisitionRecord,
  type AffiliationDecisionRecord,
  type AffiliationProposalRecord,
  type AssetRecord,
  type AuthorAliasRecord,
  type AuthorDecisionRecord,
  type AuthorRecord,
  type AuthorshipRecord,
  type BibliographicIdScheme,
  type CitationEdgeRecord,
  type CitationMentionRecord,
  type ConceptDecisionRecord,
  type ConceptRecord,
  type DescriptorRecord,
  type EquivalenceDecisionRecord,
  type EquivalenceProposalRecord,
  type ImportAlias,
  type ImportRecord,
  type KeywordLabelRecord,
  type PendingRecord,
  type SourceRecord,
  type SourceVersionRecord,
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
} from "./records.js";
import {
  RETRACTION_CHECK_DIRECTORY,
  RETRACTION_DECISION_DIRECTORY,
  type RetractionCheckRecord,
  type RetractionDecisionRecord,
  validateRetractionCheckRecord,
  validateRetractionDecisionRecord,
} from "./retractions.js";
import {
  foldSourceEdits,
  orderedSourceEdits,
  SOURCE_EDIT_DIRECTORY,
  type SourceEditRecord,
  validateSourceEditRecord,
} from "./source-edits.js";

/** Everything the library currently holds, as read from the committed files. */
export interface CatalogState {
  readonly acquisitions?: readonly AcquisitionRecord[];
  readonly descriptors?: readonly DescriptorRecord[];
  readonly sources: readonly SourceRecord[];
  readonly assets: readonly AssetRecord[];
  readonly concepts: readonly ConceptRecord[];
  readonly versions: readonly SourceVersionRecord[];
  readonly authors: readonly AuthorRecord[];
  readonly authorships: readonly AuthorshipRecord[];
  readonly keywordLabels: readonly KeywordLabelRecord[];
  readonly pending: readonly PendingRecord[];
  readonly edges: readonly CitationEdgeRecord[];
  readonly mentions: readonly CitationMentionRecord[];
  readonly imports: readonly ImportRecord[];
  /** Reversible merge/split decisions. Append-only; never a rewrite of a source. */
  readonly identityEvents: readonly IdentityEvent[];
  /** Undone concept bindings (#157); `concepts` above already reflects them. */
  readonly conceptDecisions?: readonly ConceptDecisionRecord[];
  readonly equivalenceProposals?: readonly EquivalenceProposalRecord[];
  readonly equivalenceDecisions?: readonly EquivalenceDecisionRecord[];
  /** People's decisions about author pairs (#156); the latest per pair is in force. */
  readonly authorDecisions?: readonly AuthorDecisionRecord[];
  readonly authorAliases?: readonly AuthorAliasRecord[];
  readonly affiliationProposals?: readonly AffiliationProposalRecord[];
  readonly affiliationDecisions?: readonly AffiliationDecisionRecord[];
}

/** One citation relation with the mentions that produced it. */
export interface CitationView {
  readonly edge: CitationEdgeRecord;
  readonly citingVersionId: string;
  readonly citedSourceId: string;
  readonly citedTitle?: string;
  readonly mentions: readonly CitationMentionRecord[];
}

/** Where one source came from, reachable without reading its files. */
export interface SourceProvenance {
  readonly sourceId: string;
  readonly assertions: readonly {
    readonly scheme: string;
    readonly value: string;
    readonly origin: string;
  }[];
  readonly versions: readonly {
    readonly id: string;
    readonly versionKind: string;
    readonly issued?: string;
    readonly assetIds: readonly string[];
  }[];
  readonly authorships: readonly {
    readonly versionId: string;
    readonly authorId: string;
    readonly displayName: string;
    readonly position: number;
  }[];
  readonly importIds: readonly string[];
  readonly edgeIds: readonly string[];
}

interface Loaded {
  readonly state: CatalogState & {
    readonly descriptors: readonly DescriptorRecord[];
    readonly acquisitions: readonly AcquisitionRecord[];
    /** The person's edits of accepted references (ADR-0057); `sources` and the rest already reflect them. */
    readonly sourceEdits: readonly SourceEditRecord[];
    /** What databases filled in, and the attempts that failed (ADR-0010); `sources` and the rest reflect them under the edits. */
    readonly enrichments: readonly EnrichmentRecord[];
    /** The acts of excluding and restoring sources (ADR-0058); `sources` and the rest already reflect them. */
    readonly exclusions: readonly ExclusionRecord[];
    /** What the sources answered when asked about retractions, and what the person decided (ADR-0020). */
    readonly retractionChecks: readonly RetractionCheckRecord[];
    readonly retractionDecisions: readonly RetractionDecisionRecord[];
    /** The DOIs found by a title, and what the person answered (ADR-0010). */
    readonly doiMatches: readonly DoiMatchRecord[];
  };
  readonly problems: readonly string[];
}

const DIRECTORIES = {
  acquisitions: "library/acquisitions",
  descriptors: "library/descriptors",
  sources: "library/sources",
  assets: "library/assets",
  concepts: "library/concepts",
  versions: "library/versions",
  authors: "library/authors",
  authorships: "library/authorships",
  keywordLabels: "library/keywords",
  pending: "library/pending",
  edges: "library/edges",
  mentions: "library/mentions",
  imports: "library/imports",
  identityEvents: "library/identity",
  conceptDecisions: "library/concept-decisions",
  equivalenceProposals: "library/equivalence-proposals",
  equivalenceDecisions: "library/equivalence-decisions",
  authorDecisions: "library/author-decisions",
  authorAliases: "library/author-aliases",
  affiliationProposals: "library/affiliation-proposals",
  affiliationDecisions: "library/affiliation-decisions",
  sourceEdits: SOURCE_EDIT_DIRECTORY,
  enrichments: ENRICHMENT_DIRECTORY,
  exclusions: EXCLUSION_DIRECTORY,
  retractionChecks: RETRACTION_CHECK_DIRECTORY,
  retractionDecisions: RETRACTION_DECISION_DIRECTORY,
  citationCounts: CITATION_COUNT_DIRECTORY,
  doiMatches: DOI_MATCH_DIRECTORY,
} as const;
/** Every folder of records that the catalog reads. */
export const RECORD_DIRECTORIES: readonly string[] = Object.values(DIRECTORIES);

/** What one record file held: its record, or what is wrong with it. */
type ReadFile = { readonly record: unknown } | { readonly problem: string };
/** The files of a library that were read, by their path in it, each with the stamp it had just before. */
type ReadFiles = Map<string, { readonly stamp: string; readonly read: ReadFile }>;

function readRecord(
  root: string,
  path: string,
  validate: (value: unknown) => readonly { path: string; message: string }[],
): ReadFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(root, path), "utf8")) as unknown;
  } catch {
    return { problem: `${path}: not readable as JSON` };
  }
  const found = validate(parsed);
  return found.length > 0
    ? {
        problem: `${path}: ${found.map((problem) => `${problem.path} ${problem.message}`).join("; ")}`,
      }
    : { record: parsed };
}

/** The records of one folder. With `disk`, a file that is as it was when it was last read is not read again. */
function readRecords(
  root: string,
  directory: string,
  validate: (value: unknown) => readonly { path: string; message: string }[],
  disk?: {
    readonly stamps: ReadonlyMap<string, string>;
    readonly before: ReadFiles;
    readonly now: ReadFiles;
  },
): { records: unknown[]; problems: string[] } {
  const full = join(root, directory);
  if (!existsSync(full)) return { records: [], problems: [] };
  const records: unknown[] = [];
  const problems: string[] = [];
  for (const file of readdirSync(full).sort()) {
    if (!file.endsWith(".json")) continue;
    const path = `${directory}/${file}`;
    const stamp = disk?.stamps.get(path);
    const kept = disk?.before.get(path);
    const read =
      kept !== undefined && kept.stamp === stamp ? kept.read : readRecord(root, path, validate);
    if (stamp !== undefined) disk?.now.set(path, { stamp, read });
    if ("problem" in read) problems.push(read.problem);
    else records.push(read.record);
  }
  return { records, problems };
}

function sortById<T extends { readonly id: string }>(records: readonly T[]): T[] {
  return [...records].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
}

/** Order by the numeric id suffix, which admission allocates monotonically. */
function byNumericId<T extends { readonly id: string }>(records: readonly T[]): T[] {
  const n = (id: string) => BigInt(/-(\d+)$/.exec(id)?.[1] ?? "0");
  return [...records].sort((a, b) => (n(a.id) < n(b.id) ? -1 : n(a.id) > n(b.id) ? 1 : 0));
}

/**
 * Concepts as currently in force: each decision removes some labels or the whole binding, in
 * order. A concept left with fewer than two labels is no longer a concept. The binding records
 * themselves are never changed.
 */
function effectiveConcepts(
  concepts: readonly ConceptRecord[],
  decisions: readonly ConceptDecisionRecord[],
): ConceptRecord[] {
  const out: ConceptRecord[] = [];
  for (const concept of concepts) {
    let labels = concept.equivalences;
    for (const d of decisions) {
      if (d.conceptId !== concept.id) continue;
      labels =
        d.labelIds === undefined ? [] : labels.filter((e) => !d.labelIds?.includes(e.labelId));
    }
    if (labels.length >= 2)
      out.push(labels === concept.equivalences ? concept : { ...concept, equivalences: labels });
  }
  return out;
}

/**
 * What a library looks like on disk, cheaply: the name, size and modification time of every
 * record file. A committed write (an atomic rename), a removal, and an edit made in place by a
 * person or another tool all change it. It costs one stat per file, not a read and parse of
 * every record.
 */
function diskSignature(root: string): { signature: string; stamps: ReadonlyMap<string, string> } {
  const parts: string[] = [];
  const stamps = new Map<string, string>();
  for (const directory of Object.values(DIRECTORIES)) {
    const path = join(root, directory);
    let names: string[];
    try {
      names = readdirSync(path);
    } catch {
      parts.push(`${directory}:-`);
      continue;
    }
    parts.push(directory);
    for (const name of names.sort()) {
      try {
        const stat = statSync(join(path, name), { bigint: true });
        const stamp = `${stat.size}:${stat.mtimeNs}`;
        stamps.set(`${directory}/${name}`, stamp);
        parts.push(`${name}:${stamp}`);
      } catch {
        // Removed between the listing and the stat: the next call sees the removal.
      }
    }
  }
  return { signature: parts.join("|"), stamps };
}

/** One read per library until it changes on disk (ADR-0027): every read-only path shares it. */
const loadedCache = new Map<
  string,
  {
    readonly signature: string;
    readonly mark: TreeMark | undefined;
    readonly loaded: Loaded;
    readonly files: ReadFiles;
  }
>();

/**
 * Every committed library file, read once and kept until the library changes on disk. The result
 * is shared by every caller and must not be mutated (its types are read-only). Invalid files are
 * reported, not fatal.
 */
export function loadCatalogState(root: string): Loaded {
  const key = resolve(root);
  const cached = loadedCache.get(key);
  // Nothing moved under the library since it was last checked (this process's own writes count at
  // once, another program's when its event arrives, and trust ends after TRUST_MS): no file is stat'ed.
  if (cached !== undefined && unchanged(cached.mark)) return cached.loaded;
  // The mark and the signature are taken before reading: a write during the read changes them, so
  // the next call reads again rather than keeping a half-old state.
  const mark = treeMark(key);
  const { signature, stamps } = diskSignature(key);
  if (cached !== undefined && cached.signature === signature) {
    loadedCache.set(key, { ...cached, mark });
    return cached.loaded;
  }
  // One change is one file to read, and not the whole library again.
  const files: ReadFiles = new Map();
  const loaded = readCatalogState(key, undefined, {
    stamps,
    before: cached?.files ?? new Map(),
    now: files,
  });
  loadedCache.set(key, { signature, mark, loaded, files });
  return loaded;
}

/** Reads the library; `without`, as it would be had that identity decision not been made. */
function readCatalogState(
  root: string,
  without?: string,
  disk?: Parameters<typeof readRecords>[3],
): Loaded {
  const problems: string[] = [];
  const take = <T>(
    directory: string,
    validate: (value: unknown) => readonly { path: string; message: string }[],
  ) => {
    const result = readRecords(root, directory, validate, disk);
    problems.push(...result.problems);
    return result.records as T[];
  };

  const conceptDecisions = byNumericId(
    take<ConceptDecisionRecord>(DIRECTORIES.conceptDecisions, validateConceptDecisionRecord),
  );
  const state: Omit<
    Loaded["state"],
    | "sourceEdits"
    | "enrichments"
    | "exclusions"
    | "retractionChecks"
    | "retractionDecisions"
    | "doiMatches"
  > = {
    acquisitions: sortById(
      take<AcquisitionRecord>(DIRECTORIES.acquisitions, validateAcquisitionRecord),
    ),
    // A count asked for again is one more thing a database said about the reference.
    descriptors: [
      ...sortById(take<DescriptorRecord>(DIRECTORIES.descriptors, validateDescriptorRecord)),
      ...countDescriptors(
        byNumericId(
          take<CitationCountRecord>(DIRECTORIES.citationCounts, validateCitationCountRecord),
        ),
      ),
    ],
    sources: sortById(take<SourceRecord>(DIRECTORIES.sources, validateSourceRecord)),
    assets: sortById(take<AssetRecord>(DIRECTORIES.assets, validateAssetRecord)),
    concepts: effectiveConcepts(
      sortById(take<ConceptRecord>(DIRECTORIES.concepts, validateConceptRecord)),
      conceptDecisions,
    ),
    versions: sortById(
      take<SourceVersionRecord>(DIRECTORIES.versions, validateSourceVersionRecord),
    ),
    authors: sortById(take<AuthorRecord>(DIRECTORIES.authors, validateAuthorRecord)),
    authorships: sortById(
      take<AuthorshipRecord>(DIRECTORIES.authorships, validateAuthorshipRecord),
    ),
    keywordLabels: sortById(
      take<KeywordLabelRecord>(DIRECTORIES.keywordLabels, validateKeywordLabelRecord),
    ),
    pending: sortById(take<PendingRecord>(DIRECTORIES.pending, validatePendingRecord)),
    edges: sortById(take<CitationEdgeRecord>(DIRECTORIES.edges, validateCitationEdgeRecord)),
    mentions: sortById(
      take<CitationMentionRecord>(DIRECTORIES.mentions, validateCitationMentionRecord),
    ),
    imports: sortById(take<ImportRecord>(DIRECTORIES.imports, validateImportRecord)),
    // Ids are allocated monotonically at admission, unlike caller timestamps.
    identityEvents: orderedIdentityEvents(
      take<IdentityEvent>(DIRECTORIES.identityEvents, validateIdentityEvent),
    ).filter(({ id }) => id !== without),
    conceptDecisions,
    equivalenceProposals: byNumericId(
      take<EquivalenceProposalRecord>(
        DIRECTORIES.equivalenceProposals,
        validateEquivalenceProposalRecord,
      ),
    ),
    equivalenceDecisions: byNumericId(
      take<EquivalenceDecisionRecord>(
        DIRECTORIES.equivalenceDecisions,
        validateEquivalenceDecisionRecord,
      ),
    ),
    authorDecisions: byNumericId(
      take<AuthorDecisionRecord>(DIRECTORIES.authorDecisions, validateAuthorDecisionRecord),
    ),
    authorAliases: byNumericId(
      take<AuthorAliasRecord>(DIRECTORIES.authorAliases, validateAuthorAliasRecord),
    ),
    affiliationProposals: byNumericId(
      take<AffiliationProposalRecord>(
        DIRECTORIES.affiliationProposals,
        validateAffiliationProposalRecord,
      ),
    ),
    affiliationDecisions: byNumericId(
      take<AffiliationDecisionRecord>(
        DIRECTORIES.affiliationDecisions,
        validateAffiliationDecisionRecord,
      ),
    ),
  };
  const sourceEdits = orderedSourceEdits(
    take<SourceEditRecord>(DIRECTORIES.sourceEdits, validateSourceEditRecord),
  );
  const enrichments = orderedSourceEdits(
    take<EnrichmentRecord>(DIRECTORIES.enrichments, validateEnrichmentRecord),
  );
  const exclusions = orderedExclusions(
    take<ExclusionRecord>(DIRECTORIES.exclusions, validateExclusionRecord),
  );
  const read = {
    ...foldSourceEdits(foldEnrichments(state, enrichments), sourceEdits),
    sourceEdits,
    enrichments,
    exclusions,
    retractionChecks: byNumericId(
      take<RetractionCheckRecord>(DIRECTORIES.retractionChecks, validateRetractionCheckRecord),
    ),
    retractionDecisions: byNumericId(
      take<RetractionDecisionRecord>(
        DIRECTORIES.retractionDecisions,
        validateRetractionDecisionRecord,
      ),
    ),
    doiMatches: byNumericId(take<DoiMatchRecord>(DIRECTORIES.doiMatches, validateDoiMatchRecord)),
  };
  return {
    // Merges first: what leaves the library with a reference is all that is read as its own.
    state: foldExclusions(foldMerges(read, joinsInForce(state.identityEvents)), exclusions),
    problems,
  };
}

/** What is wrong with the records of a folder that is not in use yet: it is not kept, nor watched. */
export const readProblems = (root: string): readonly string[] => readCatalogState(root).problems;

/** Author display names per source, in authorship order. Used by resolution and queries. */
function authorNamesBySource(state: CatalogState): Map<string, readonly string[]> {
  const names = new Map<string, string[]>();
  const sourceOf = new Map(state.versions.map((version) => [version.id, version.sourceId]));
  const sources = new Set(state.sources.map((source) => source.id));
  const nameOf = new Map([...state.authors].reverse().map((one) => [one.id, one.displayName]));
  for (const authorship of [...state.authorships].sort((a, b) => a.position - b.position)) {
    const sourceId = sourceOf.get(authorship.sourceVersionId);
    const name = nameOf.get(authorship.authorId);
    if (sourceId === undefined || name === undefined || !sources.has(sourceId)) continue;
    const own = names.get(sourceId);
    if (own === undefined) names.set(sourceId, [name]);
    else own.push(name);
  }
  return names;
}

/** Load the admission-ready library state: sources with versions and author names. */
export function loadLibraryState(
  root: string,
): LibraryState & { readonly problems: readonly string[] } {
  const { state, problems } = loadCatalogState(root);
  const authorNames = authorNamesBySource(state);
  const versions = grouped(state.versions, (version) => version.sourceId);
  return {
    sources: state.sources.map((source) => ({
      source,
      versions: versions.get(source.id) ?? [],
      ...(authorNames.get(source.id) === undefined
        ? {}
        : { authorNames: authorNames.get(source.id) as readonly string[] }),
    })),
    authors: state.authors,
    authorships: state.authorships,
    keywordLabels: state.keywordLabels,
    pending: state.pending,
    edges: state.edges,
    problems,
  };
}

function matchesIdentifier(
  scheme: BibliographicIdScheme,
  query: string,
  assertions: readonly { readonly scheme: string; readonly value: string }[],
): boolean {
  const normalized = normalizeIdentifier(scheme, query);
  return assertions.some((assertion) => {
    if (assertion.scheme !== scheme) return false;
    if (normalized === undefined) return assertion.value === query.trim();
    const stored = normalizeIdentifier(scheme, assertion.value);
    return (stored?.value ?? assertion.value) === normalized.value;
  });
}

/** A read-only presentation of a possible equivalence between two libraries. */
export interface FederatedEquivalence {
  readonly leftSourceId: string;
  readonly rightSourceId: string;
  readonly evidence: readonly { readonly scheme: string; readonly value: string }[];
}

/**
 * Compare two independent libraries for possible equivalence.
 *
 * Presentation only: it reads both catalogs, writes nothing into either, and
 * never merges or qualifies an id as shared. Two libraries stay independent even
 * when they hold the same work.
 */
export function federatedEquivalence(
  left: LibraryCatalog,
  right: LibraryCatalog,
): readonly FederatedEquivalence[] {
  const found: FederatedEquivalence[] = [];
  const seen = new Set<string>();
  for (const leftSource of left.state.sources) {
    for (const leftAssertion of leftSource.externalIds) {
      const normalized = normalizeIdentifier(leftAssertion.scheme, leftAssertion.value);
      const value = normalized?.value ?? leftAssertion.value;
      for (const rightSource of right.state.sources) {
        for (const rightAssertion of rightSource.externalIds) {
          if (rightAssertion.scheme !== leftAssertion.scheme) continue;
          const rightNormalized = normalizeIdentifier(rightAssertion.scheme, rightAssertion.value);
          if ((rightNormalized?.value ?? rightAssertion.value) !== value) continue;
          const key = `${leftSource.id}|${rightSource.id}|${leftAssertion.scheme}:${value}`;
          if (seen.has(key)) continue;
          seen.add(key);
          found.push({
            leftSourceId: leftSource.id,
            rightSourceId: rightSource.id,
            evidence: [{ scheme: leftAssertion.scheme, value }],
          });
        }
      }
    }
  }
  return found.sort((a, b) =>
    `${a.leftSourceId}|${a.rightSourceId}` < `${b.leftSourceId}|${b.rightSourceId}` ? -1 : 1,
  );
}

/** Read-only queries over the committed library. */
const catalogs = new WeakMap<Loaded, LibraryCatalog>();

export class LibraryCatalog {
  readonly root: string;
  readonly state: Loaded["state"];
  readonly problems: readonly string[];

  private readonly joins: readonly JoinInForce[];
  /** What belongs to what, made when it is first asked for: a table asks once per row, of a state that never changes. */
  private looked:
    | {
        readonly sources: ReadonlyMap<string, SourceRecord>;
        readonly versions: ReadonlyMap<string, readonly SourceVersionRecord[]>;
        readonly assets: ReadonlyMap<string, readonly AssetRecord[]>;
        readonly authorships: ReadonlyMap<string, readonly AuthorshipRecord[]>;
        readonly names: ReadonlyMap<string, string>;
        readonly cited: ReadonlyMap<string, readonly CitationEdgeRecord[]>;
        readonly citing: ReadonlyMap<string, readonly CitationEdgeRecord[]>;
        readonly resolved: ReadonlyMap<string, readonly ImportRecord[]>;
      }
    | undefined;

  private get lookup() {
    const { state } = this;
    this.looked ??= {
      // Of two records with one id, the first is the one that counts.
      sources: new Map([...state.sources].reverse().map((source) => [source.id, source])),
      versions: grouped(state.versions, (version) => version.sourceId),
      assets: grouped(state.assets, (asset) => asset.sourceVersionId),
      authorships: grouped(state.authorships, (one) => one.sourceVersionId),
      names: new Map([...state.authors].reverse().map((one) => [one.id, one.displayName])),
      cited: grouped(state.edges, (edge) => edge.citedSourceId ?? ""),
      citing: grouped(state.edges, (edge) => edge.citingVersionId),
      resolved: new Map(
        [
          ...grouped(
            state.imports.flatMap((record) =>
              [...new Set((record.resolutions ?? []).map((entry) => entry.sourceId ?? ""))].map(
                (sourceId) => ({ sourceId, record }),
              ),
            ),
            (one) => one.sourceId,
          ),
        ].map(([sourceId, all]) => [sourceId, all.map(({ record }) => record)]),
      ),
    };
    return this.looked;
  }

  /** What the versions of a source have, in the order the library has it. */
  private ofVersions<T>(
    sourceId: string,
    byVersion: ReadonlyMap<string, readonly T[]>,
    all: readonly T[],
  ): readonly T[] {
    const own = this.versionsOf(sourceId).flatMap(({ id }) => {
      const items = byVersion.get(id);
      return items === undefined ? [] : [items];
    });
    if (own.length < 2) return own[0] ?? [];
    const wanted = new Set(own.flat());
    return all.filter((item) => wanted.has(item));
  }

  /** The files recorded for a source, oldest first. */
  assetsOf(sourceId: string): readonly AssetRecord[] {
    return this.ofVersions(sourceId, this.lookup.assets, this.state.assets);
  }

  private constructor(root: string, state: Loaded["state"], problems: readonly string[]) {
    this.root = root;
    this.state = state;
    this.joins = joinsInForce(state.identityEvents);
    this.problems = problems;
  }

  /** Open the library at `root` and build the projection. */
  static open(root: string): LibraryCatalog {
    const loaded = loadCatalogState(root);
    // The projection is built once per loaded state, so an unchanged library costs nothing.
    const built = catalogs.get(loaded);
    if (built !== undefined && built.root === root) return built;
    const catalog = new LibraryCatalog(root, loaded.state, loaded.problems);
    catalogs.set(loaded, catalog);
    return catalog;
  }

  /** The library as it would be read had one identity decision not been made: what a split gives back. */
  static without(root: string, eventId: string): LibraryCatalog {
    const { state, problems } = readCatalogState(resolve(root), eventId);
    return new LibraryCatalog(root, state, problems);
  }

  /** The id a reference is shown under: its own, or the one of the reference it was joined with. */
  resolve(id: string): string {
    let shown = id;
    for (const { from, to } of this.joins) if (from === shown) shown = to;
    return shown;
  }

  /** The ids that are read as this reference: its own first, then the ones joined with it. */
  idsOf(id: string): readonly string[] {
    const shown = this.resolve(id);
    const joined = new Set(this.joins.map(({ from }) => from));
    return [shown, ...[...joined].filter((one) => this.resolve(one) === shown)];
  }

  /** The joins a split would undo, oldest first: the merges in force made of this reference. */
  joinsOf(id: string): readonly JoinInForce[] {
    const ids = this.idsOf(id);
    return this.joins.filter(({ to }) => ids.includes(to));
  }

  source(id: string): SourceRecord | undefined {
    return this.lookup.sources.get(this.resolve(id));
  }

  versionsOf(sourceId: string): readonly SourceVersionRecord[] {
    return this.lookup.versions.get(this.resolve(sourceId)) ?? [];
  }

  /** Edges whose citing version is `citingVersionId`. */
  outgoingCitations(citingVersionId: string): readonly CitationView[] {
    return this.state.edges
      .filter((edge) => edge.citingVersionId === citingVersionId)
      .map((edge) => this.view(edge));
  }

  /** Edges whose cited source is `citedSourceId`. */
  incomingCitations(citedSourceId: string): readonly CitationView[] {
    return this.state.edges
      .filter((edge) => edge.citedSourceId === citedSourceId)
      .map((edge) => this.view(edge));
  }

  /** Mentions that never resolved to an edge. */
  unresolvedMentions(): readonly CitationMentionRecord[] {
    return this.state.mentions.filter((mention) => mention.edgeId === undefined);
  }

  /** References that stayed pending: raw text, reason and candidates preserved. */
  pendingReferences(): readonly PendingRecord[] {
    return this.state.pending;
  }

  /** Sources carrying a matching normalized identifier assertion. */
  byIdentifier(scheme: BibliographicIdScheme, value: string): readonly SourceRecord[] {
    return this.state.sources.filter((source) => {
      const assertions = source.externalIds.map((assertion) => ({
        scheme: assertion.scheme,
        value: assertion.value,
      }));
      return matchesIdentifier(scheme, value, assertions);
    });
  }

  /** Sources whose declared authors include the same person comparison key. */
  byAuthor(name: string): readonly SourceRecord[] {
    const wanted = personNameKey(name);
    if (wanted === "|") return [];
    return this.state.sources.filter((source) => {
      const versionIds = new Set(this.versionsOf(source.id).map((version) => version.id));
      return this.state.authorships.some((authorship) => {
        if (!versionIds.has(authorship.sourceVersionId)) return false;
        const author = this.state.authors.find((candidate) => candidate.id === authorship.authorId);
        if (author === undefined) return false;
        const origin = this.state.imports.find(
          (record) => record.id === author.provenance.importId,
        );
        const bibtex = origin?.format === "bibtex" && origin.adapterVersion !== "adapter.bibtex.v1";
        if (personNameKey(author.displayName, bibtex) === personNameKey(name, bibtex)) return true;
        // Structured lookup is authorized only for corrected BibTeX provenance.
        // Legacy and other formats retain their original display-key behavior.
        if (!bibtex || author.familyName === undefined) return false;
        const declared = `{${author.familyName}}${author.givenName === undefined ? "" : `, ${author.givenName}`}`;
        return personNameKey(declared, true) === personNameKey(name, true);
      });
    });
  }

  /** Sources declaring this exact label. Synonyms are never expanded implicitly. */
  byKeyword(label: string): readonly SourceRecord[] {
    const wanted = titleKey(label);
    if (wanted.length === 0) return [];
    const matching = new Set(
      this.state.keywordLabels
        .filter((keyword) => titleKey(keyword.label) === wanted)
        .map((keyword) => keyword.id),
    );
    return this.state.sources.filter((source) =>
      source.keywordLabels.some((labelId) => matching.has(labelId)),
    );
  }

  /** Sources in one collection. Membership is organization, not identity or citation. */
  inCollection(collectionId: string): readonly SourceRecord[] {
    return this.state.sources.filter((source) => source.collectionIds.includes(collectionId));
  }

  /**
   * The current presentation id, in admitted decision order. A split undoes the
   * latest matching merge edges while preserving earlier equivalence groups;
   * it never chooses a destination for the subject or rewrites an original id.
   * Historical entity and citation queries deliberately do not use this view.
   */
  currentSourceId(sourceId: string): string {
    const active = mergesInForce(this.state.identityEvents);
    const current = new Map(
      [...this.state.sources.map(({ id }) => id), ...active.map(({ from }) => from)].map((id) => [
        id,
        id,
      ]),
    );
    for (const edge of active) {
      const from = current.get(edge.from) ?? edge.from;
      const to = current.get(edge.to) ?? edge.to;
      for (const [id, resolved] of current) {
        if (resolved === from) current.set(id, to);
      }
    }
    return current.get(sourceId) ?? sourceId;
  }

  /** The recorded identity decisions that mention this id, oldest first. */
  identityHistory(sourceId: string): readonly IdentityEvent[] {
    return this.state.identityEvents.filter(
      (event) =>
        event.subject.id === sourceId ||
        event.sources.some((source) => source.id === sourceId) ||
        event.mapping.some((mapping) => mapping.from === sourceId || mapping.to.includes(sourceId)),
    );
  }

  /**
   * What still points at a superseded id. Reported for explicit rebinding; the
   * library never retargets a version, an asset, a mention or an edge by itself.
   */
  affectedBySupersededId(sourceId: string): {
    readonly versionIds: readonly string[];
    readonly edgeIds: readonly string[];
    readonly mentionIds: readonly string[];
  } {
    const versionIds = this.state.versions
      .filter((version) => version.sourceId === sourceId)
      .map((version) => version.id);
    const edgeIds = this.state.edges
      .filter(
        (edge) => edge.citedSourceId === sourceId || versionIds.includes(edge.citingVersionId),
      )
      .map((edge) => edge.id);
    const mentionIds = this.state.mentions
      .filter((mention) =>
        mention.citingVersionId === undefined
          ? false
          : versionIds.includes(mention.citingVersionId),
      )
      .map((mention) => mention.id);
    return { versionIds, edgeIds, mentionIds };
  }

  /**
   * Current uses requiring explicit reassessment/rebinding after an identity
   * correction. This reports historical pointers even after a split restores
   * the original id. Claim/artifact/question impact remains the M1 query, not a
   * second library implementation. Checks remain available via FileLedger.checks.
   */
  async affectedCurrentUses(sourceId: string) {
    const ledger = new FileLedger(this.root);
    // What rests on a reference joined with this one rests on this one.
    const ids = this.idsOf(sourceId);
    const impacts = await Promise.all(ids.map((id) => ledger.impact(id)));
    const all = (of: (impact: (typeof impacts)[number]) => readonly string[]) =>
      [...new Set(impacts.flatMap(of))].sort();
    const evidenceLinkIds: string[] = [];
    for (const entity of ledger.indexedEntities()) {
      if (entity.kind !== "evidence-link") continue;
      const link = JSON.parse(readFileSync(join(this.root, entity.path), "utf8")) as {
        target?: { kind?: string; id?: string };
      };
      if (link.target?.kind === "source" && ids.includes(link.target.id ?? "")) {
        evidenceLinkIds.push(entity.id);
      }
    }
    return {
      ...this.affectedBySupersededId(sourceId),
      affectedClaims: all((impact) => impact.affectedClaims),
      affectedArtifacts: all((impact) => impact.affectedArtifacts),
      affectedQuestions: all((impact) => impact.affectedQuestions),
      evidenceLinkIds: evidenceLinkIds.sort(),
    };
  }

  /** The citekeys one import declared. They are aliases inside that import only. */
  aliases(importId: string): readonly ImportAlias[] {
    return this.state.imports.find((record) => record.id === importId)?.aliases ?? [];
  }

  /**
   * The citekeys the imports declared, by source: for each source, every distinct key, in the order of
   * the imports that declared them (admission time, then import id, then position). A key is an alias an
   * import asserted, never the source's identity (ADR-0008); entries an import left pending have no source
   * and are not listed.
   */
  importKeysBySource(): ReadonlyMap<string, readonly string[]> {
    const imports = [...this.state.imports].sort(
      (a, b) => (a.admittedAt ?? "").localeCompare(b.admittedAt ?? "") || a.id.localeCompare(b.id),
    );
    const bySource = new Map<string, string[]>();
    for (const record of imports) {
      const sourceAt = new Map<number, string>();
      for (const resolution of record.resolutions ?? [])
        if (resolution.sourceId !== undefined)
          sourceAt.set(resolution.position, resolution.sourceId);
      for (const alias of [...(record.aliases ?? [])].sort((a, b) => a.position - b.position)) {
        const sourceId = sourceAt.get(alias.position);
        if (sourceId === undefined) continue;
        const keys = bySource.get(sourceId) ?? [];
        if (!keys.includes(alias.key)) keys.push(alias.key);
        bySource.set(sourceId, keys);
      }
    }
    return bySource;
  }

  /** Everything recorded about where one source came from. */
  provenance(sourceId: string): SourceProvenance | undefined {
    const source = this.source(sourceId);
    if (source === undefined) return undefined;
    const versions = this.versionsOf(sourceId);
    const versionIds = new Set(versions.map((version) => version.id));
    const recorded = this.ofVersions(sourceId, this.lookup.authorships, this.state.authorships);
    const authorships = [...recorded]
      .sort((left, right) => left.position - right.position)
      .map((authorship) => ({
        versionId: authorship.sourceVersionId,
        authorId: authorship.authorId,
        displayName: this.lookup.names.get(authorship.authorId) ?? authorship.authorId,
        position: authorship.position,
      }));
    const importIds = new Set<string>([source.provenance.importId]);
    for (const version of versions) importIds.add(version.provenance.importId);
    for (const authorship of recorded) importIds.add(authorship.provenance.importId);
    const incomingAssertions = (this.lookup.resolved.get(sourceId) ?? []).flatMap((record) => {
      const resolutions = (record.resolutions ?? []).filter((entry) => entry.sourceId === sourceId);
      if (resolutions.length > 0) importIds.add(record.id);
      // These assertions preserve origin; they do not become resolution authority.
      // Initial admission assertions already live on the original source.
      const reusedPositions = new Set(
        resolutions.filter((entry) => entry.action === "reused").map((entry) => entry.position),
      );
      return (record.entryRecords ?? [])
        .filter((entry) => reusedPositions.has(entry.position))
        .flatMap((entry) => entry.assertions ?? []);
    });
    const edgeIds = [
      ...new Set(
        [
          ...(this.lookup.cited.get(sourceId) ?? []),
          ...[...versionIds].flatMap((id) => this.lookup.citing.get(id) ?? []),
        ].map((edge) => edge.id),
      ),
    ].sort();
    return {
      sourceId,
      assertions: [...source.externalIds, ...incomingAssertions].map((assertion) => ({
        scheme: assertion.scheme,
        value: assertion.value,
        origin: assertion.origin,
      })),
      versions: versions.map((version) => ({
        id: version.id,
        versionKind: version.versionKind,
        ...(version.issued === undefined ? {} : { issued: version.issued }),
        assetIds: version.assetIds,
      })),
      authorships,
      importIds: [...importIds].sort(),
      edgeIds,
    };
  }

  /** A canonical serialization of the projection, for rebuild-equality checks. */
  snapshot(): string {
    return canonicalJson({
      sources: this.state.sources,
      ...(this.state.acquisitions.length === 0 ? {} : { acquisitions: this.state.acquisitions }),
      ...(this.state.descriptors.length === 0 ? {} : { descriptors: this.state.descriptors }),
      ...(this.state.assets.length === 0 ? {} : { assets: this.state.assets }),
      ...(this.state.concepts.length === 0 ? {} : { concepts: this.state.concepts }),
      versions: this.state.versions,
      authors: this.state.authors,
      authorships: this.state.authorships,
      keywordLabels: this.state.keywordLabels,
      pending: this.state.pending,
      edges: this.state.edges,
      mentions: this.state.mentions,
      imports: this.state.imports,
      ...(this.state.identityEvents.length === 0
        ? {}
        : { identityEvents: this.state.identityEvents }),
    });
  }

  private view(edge: CitationEdgeRecord): CitationView {
    return {
      edge,
      citingVersionId: edge.citingVersionId,
      citedSourceId: edge.citedSourceId,
      ...(this.source(edge.citedSourceId) === undefined
        ? {}
        : { citedTitle: this.source(edge.citedSourceId)?.title as string }),
      mentions: this.state.mentions.filter((mention) => mention.edgeId === edge.id),
    };
  }
}
