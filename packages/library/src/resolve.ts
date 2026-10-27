/**
 * Resolution — ARCHITECTURE.md §22.2.2 step 3, ADR-0005.
 *
 * The resolver is a decision function. It never writes, never merges and never
 * creates a canonical source. It answers one question: does this ingested entry
 * point at an existing canonical source, contradict one, have candidates, or
 * need an explicit admission decision?
 *
 * An exact identifier is strong evidence only when the metadata does not
 * contradict it. A similar title or a shared author list only proposes a
 * candidate; nothing is admitted on a low-confidence fallback.
 */

import type { IngestedEntry } from "./ingest.js";
import { normalizeIdentifier, normalizeYear, personNameKey, titleKey } from "./normalize.js";
import type {
  BibliographicIdAssertion,
  BibliographicIdScheme,
  PendingReason,
  SourceRecord,
  SourceVersionRecord,
} from "./records.js";

/** One existing canonical source the resolver may match against. */
export interface ExistingSource {
  readonly source: SourceRecord;
  readonly versions?: readonly SourceVersionRecord[];
  /** Resolved display names for this work's authors, used for candidate signals only. */
  readonly authorNames?: readonly string[];
}

/** A proposed candidate. Equal keys propose; they never decide identity. */
export interface CandidateMatch {
  readonly sourceId: string;
  /** Deterministic heuristic weight: title match 60, author+year match 40. */
  readonly score: number;
  readonly evidence: readonly string[];
}

/** Import-level policy. Admitting without an identifier must be explicit. */
export interface ResolvePolicy {
  readonly admitWithoutIdentifier?: boolean;
}

/** What the resolver concluded. Only `reuse` and `admit-new` admit anything. */
export type ResolutionDecision =
  | { readonly kind: "reuse"; readonly sourceId: string; readonly evidence: readonly string[] }
  | { readonly kind: "admit-new"; readonly evidence: readonly string[] }
  | {
      readonly kind: "pending";
      readonly reason: PendingReason;
      readonly candidates: readonly CandidateMatch[];
      readonly detail?: string;
    };

interface IdentifierKey {
  readonly scheme: BibliographicIdScheme;
  /** The normalized value, or the trimmed raw value when no rule applies. */
  readonly value: string;
  /** True when the value could not be normalized and is compared literally. */
  readonly raw: boolean;
  readonly evidence: string;
}

function keyOf(scheme: BibliographicIdScheme, rawValue: string): IdentifierKey {
  const normalized = normalizeIdentifier(scheme, rawValue);
  if (normalized !== undefined) {
    return {
      scheme,
      value: normalized.value,
      raw: false,
      evidence: `${scheme}:${normalized.value}`,
    };
  }
  const trimmed = rawValue.trim();
  return { scheme, value: trimmed, raw: true, evidence: `${scheme}:${trimmed} (raw)` };
}

/** The identifiers an entry declares. A provider id is not read: adapters map real schemes. */
function entryKeys(entry: IngestedEntry): IdentifierKey[] {
  const keys: IdentifierKey[] = [];
  const fields = entry.fields;
  if (fields.doi !== undefined) keys.push(keyOf("doi", fields.doi));
  if (fields.arxiv !== undefined) keys.push(keyOf("arxiv", fields.arxiv));
  if (fields.isbn !== undefined) keys.push(keyOf("isbn", fields.isbn));
  if (fields.openalex !== undefined) keys.push(keyOf("openalex", fields.openalex));
  if (fields.url !== undefined) keys.push(keyOf("url", fields.url));
  return keys;
}

function assertionKeys(assertions: readonly BibliographicIdAssertion[]): IdentifierKey[] {
  return assertions.map((assertion) => keyOf(assertion.scheme, assertion.value));
}

function sameKey(left: IdentifierKey, right: IdentifierKey): boolean {
  return left.scheme === right.scheme && left.value === right.value && left.raw === right.raw;
}

function yearOf(versions: readonly SourceVersionRecord[] | undefined): number | undefined {
  for (const version of versions ?? []) {
    if (version.issued === undefined) continue;
    const year = normalizeYear(version.issued);
    if (year !== undefined) return year;
  }
  return undefined;
}

function entryYear(entry: IngestedEntry): number | undefined {
  return entry.fields.year === undefined ? undefined : normalizeYear(entry.fields.year);
}

function sharedAuthorKeys(
  entryAuthors: readonly string[] | undefined,
  sourceAuthorNames: readonly string[] | undefined,
): number {
  if (entryAuthors === undefined || sourceAuthorNames === undefined) return 0;
  const entryKeys = new Set(entryAuthors.map((name) => personNameKey(name)));
  const shared = new Set<string>();
  for (const name of sourceAuthorNames) {
    const key = personNameKey(name);
    if (entryKeys.has(key)) shared.add(key);
  }
  return shared.size;
}

function emptyTitleKey(value: string | undefined): string {
  return value === undefined ? "" : titleKey(value);
}

/** Candidate signals for one existing source. Empty means "no candidate". */
function candidateEvidence(
  entry: IngestedEntry,
  existing: ExistingSource,
): { score: number; evidence: string[] } {
  const evidence: string[] = [];
  let score = 0;
  const entryTitle = emptyTitleKey(entry.fields.title);
  const sourceTitle = emptyTitleKey(existing.source.title);
  if (entryTitle.length > 0 && entryTitle === sourceTitle) {
    evidence.push("title-key-equal");
    score += 60;
  }
  const shared = sharedAuthorKeys(entry.fields.authors, existing.authorNames);
  const entryYearValue = entryYear(entry);
  const sourceYear = yearOf(existing.versions);
  if (shared >= 2 && entryYearValue !== undefined && sourceYear === entryYearValue) {
    evidence.push(`shared-author-keys:${shared}`);
    evidence.push(`year-equal:${entryYearValue}`);
    score += 40;
  }
  return { score, evidence };
}

function sortedCandidates(candidates: CandidateMatch[]): CandidateMatch[] {
  return [...candidates].sort((left, right) =>
    left.sourceId < right.sourceId ? -1 : left.sourceId > right.sourceId ? 1 : 0,
  );
}

/**
 * Resolve one ingested entry against the library's existing canonical sources.
 * Deterministic, side-effect free, and never throws on a malformed entry.
 */
export function resolveEntry(input: {
  readonly entry: IngestedEntry;
  readonly existing: readonly ExistingSource[];
  readonly policy?: ResolvePolicy;
}): ResolutionDecision {
  const { entry, existing } = input;
  const entryIdentifiers = entryKeys(entry);
  const missingTitleDetail =
    entry.fields.title === undefined || entry.fields.title.trim().length === 0
      ? `entry ${entry.key === undefined ? `at position ${entry.position}` : JSON.stringify(entry.key)} has no title; cannot create a canonical source`
      : undefined;
  // Identity uncertainty and invalid-entry context are independent diagnostics.
  // Enrich pending decisions without changing candidates or identifier reuse.
  const pendingDetail = (detail: string): string =>
    missingTitleDetail === undefined ? detail : `${detail}; ${missingTitleDetail}`;

  const matched = new Map<string, string[]>();
  for (const identifier of entryIdentifiers) {
    for (const candidate of existing) {
      for (const key of assertionKeys(candidate.source.externalIds)) {
        if (!sameKey(identifier, key)) continue;
        const evidence = matched.get(candidate.source.id) ?? [];
        if (!evidence.includes(identifier.evidence)) evidence.push(identifier.evidence);
        matched.set(candidate.source.id, evidence);
      }
    }
  }

  if (matched.size >= 2) {
    const candidates = sortedCandidates(
      [...matched.entries()].map(([sourceId, evidence]) => ({ sourceId, score: 100, evidence })),
    );
    return {
      kind: "pending",
      reason: "ambiguous-identifier",
      candidates,
      detail: pendingDetail(`one declared identifier matches ${matched.size} canonical sources`),
    };
  }

  if (matched.size === 1) {
    const [sourceId, evidence] = [...matched.entries()][0] as [string, string[]];
    const source = existing.find((candidate) => candidate.source.id === sourceId)?.source;
    const entryTitle = emptyTitleKey(entry.fields.title);
    const sourceTitle = emptyTitleKey(source?.title);
    const contribution = /^(inproceedings|conference|incollection|inbook|chapter)$/i.test(
      entry.fields.entryType ?? "",
    );
    const containerOnly =
      evidence.every((item) => item.startsWith("isbn:")) &&
      (contribution || source?.isbnScope === "container" || source?.workKind === "chapter");
    if (!containerOnly && (entryTitle.length === 0 || entryTitle === sourceTitle)) {
      return { kind: "reuse", sourceId, evidence };
    }
    return {
      kind: "pending",
      reason: "metadata-conflict",
      candidates: [{ sourceId, score: 100, evidence }],
      detail: pendingDetail(
        containerOnly
          ? "shared container ISBN cannot establish work identity"
          : `${evidence[0] ?? "identifier"} matches but the title differs: "${entry.fields.title ?? ""}" vs "${source?.title ?? ""}"`,
      ),
    };
  }

  // A new canonical source requires a title, even when an identifier or an
  // explicit policy would otherwise admit it. Keep the existing pending path
  // so the raw entry and its diagnostic commit with valid siblings. Exact
  // identifier reuse above remains a separate identity decision.
  if (missingTitleDetail !== undefined) {
    return {
      kind: "pending",
      reason: "metadata-conflict",
      candidates: [],
      detail: missingTitleDetail,
    };
  }

  const candidates: CandidateMatch[] = [];
  for (const candidate of existing) {
    const { score, evidence } = candidateEvidence(entry, candidate);
    if (evidence.length === 0) continue;
    candidates.push({ sourceId: candidate.source.id, score, evidence });
  }

  if (candidates.length > 0) {
    return {
      kind: "pending",
      reason: "no-identifier-match",
      candidates: sortedCandidates(candidates),
      detail: `${candidates.length} candidate(s) without a matching identifier`,
    };
  }

  // A declared identifier that no other source carries is a new work, not an
  // ambiguity. A value no rule can normalize is not that evidence, so it stays
  // pending until someone decides explicitly.
  const confident = entryIdentifiers.filter((identifier) => !identifier.raw);
  if (confident.length > 0) {
    return {
      kind: "admit-new",
      evidence: confident.map((identifier) => `no-canonical-match:${identifier.evidence}`),
    };
  }

  if (input.policy?.admitWithoutIdentifier === true) {
    return { kind: "admit-new", evidence: ["explicit admission policy"] };
  }
  return { kind: "pending", reason: "no-identifier-match", candidates: [] };
}
