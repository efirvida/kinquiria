/**
 * Resolution — ADR-0005.
 *
 * The resolver is a decision function. It never writes, never merges and never
 * creates a canonical source. It answers one question: does this ingested entry
 * point at an existing canonical source, contradict one, have candidates, or
 * need an explicit admission decision?
 *
 * An exact identifier is strong evidence only when the metadata does not
 * contradict it. A similar title or a shared author list only proposes a
 * candidate; nothing is admitted on a low-confidence fallback.
 *
 * The rungs are the owner's ladder (S12/T44): a work identifier first, then the
 * serial (ISSN), and finally the title. Each rung below the first is weaker on
 * purpose: the serial names a journal that legitimately holds many works, and
 * the title is only proof when the year does not contradict it.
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
  /** Sources a person said are other works than the entry: they are not compared with it. */
  readonly distinctFrom?: readonly string[];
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

/**
 * The serial an entry declares. An ISSN names the journal, not the work, so it is
 * never compared as a work identity: it confirms a title, it does not replace one.
 */
function entrySerial(entry: IngestedEntry): IdentifierKey | undefined {
  return entry.fields.issn === undefined ? undefined : keyOf("issn", entry.fields.issn);
}

/**
 * Two works that each declare a DOI, and not the same one, are two works: the authors and the year they share say
 * only that one group wrote both, which is what a series of papers is. A DOI that cannot be normalized proves nothing.
 */
function declareDifferentDois(
  entryIdentifiers: readonly IdentifierKey[],
  existing: ExistingSource,
): boolean {
  const confident = (key: IdentifierKey) => key.scheme === "doi" && !key.raw;
  return (
    entryIdentifiers.some(confident) && assertionKeys(existing.source.externalIds).some(confident)
  );
}

function sameKey(left: IdentifierKey, right: IdentifierKey): boolean {
  return left.scheme === right.scheme && left.value === right.value && left.raw === right.raw;
}

/** The existing sources that carry one identifier key. */
function sourcesCarrying(
  existing: readonly ExistingSource[],
  key: IdentifierKey,
): readonly ExistingSource[] {
  return existing.filter((candidate) =>
    assertionKeys(candidate.source.externalIds).some((assertion) => sameKey(key, assertion)),
  );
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

/**
 * The serial rung: an ISSN plus an equal title confirms one source. A different
 * title is another work in the same journal, so this rung abstains instead of
 * merging it or blocking it, and the title rung below still gets its chance.
 */
function serialRung(
  entry: IngestedEntry,
  existing: readonly ExistingSource[],
  serial: IdentifierKey | undefined,
): { readonly sourceId: string; readonly evidence: readonly string[] } | undefined {
  const entryTitle = emptyTitleKey(entry.fields.title);
  if (serial === undefined || entryTitle.length === 0) return undefined;
  const confirmed = sourcesCarrying(existing, serial).filter(
    (candidate) => emptyTitleKey(candidate.source.title) === entryTitle,
  );
  if (confirmed.length !== 1) return undefined;
  return {
    sourceId: (confirmed[0] as ExistingSource).source.id,
    evidence: [serial.evidence, "title-key-equal"],
  };
}

/**
 * A year confirms a title match when both sides declare one and they are equal, or
 * when only one side declares one. Two absent years confirm nothing: an equal
 * title alone stays a candidate, as it always has.
 */
function yearAgrees(entryYearValue: number | undefined, sourceYear: number | undefined): boolean {
  if (entryYearValue === undefined && sourceYear === undefined) return false;
  return entryYearValue === undefined || sourceYear === undefined || entryYearValue === sourceYear;
}

/** The title rung: the last rung, the only one a title alone can confirm. */
function titleRung(
  entry: IngestedEntry,
  existing: readonly ExistingSource[],
): { readonly sourceId: string; readonly evidence: readonly string[] } | undefined {
  const entryTitle = emptyTitleKey(entry.fields.title);
  if (entryTitle.length === 0) return undefined;
  const entryYearValue = entryYear(entry);
  const confirmed = existing.filter(
    (candidate) =>
      emptyTitleKey(candidate.source.title) === entryTitle &&
      yearAgrees(entryYearValue, yearOf(candidate.versions)),
  );
  if (confirmed.length !== 1) return undefined;
  const only = confirmed[0] as ExistingSource;
  const sourceYear = yearOf(only.versions);
  return {
    sourceId: only.source.id,
    evidence: [
      "title-key-equal",
      entryYearValue !== undefined && sourceYear !== undefined
        ? `year-equal:${entryYearValue}`
        : "year-absent",
    ],
  };
}

/**
 * The sources of a library by all that an entry can share with them: an identifier, a title, an author of the same year.
 * Every rung of the ladder asks for one of the three, so an entry resolved against `near(entry)` gets the answer that the
 * whole library gives, and an import does not compare each entry with every source.
 */
export class SourceIndex {
  readonly #sources: ExistingSource[] = [];
  readonly #places = new Map<string, number[]>();

  constructor(existing: Iterable<ExistingSource> = []) {
    for (const source of existing) this.add(source);
  }

  add(existing: ExistingSource): void {
    const place = this.#sources.push(existing) - 1;
    for (const key of signsOf(existing)) {
      const places = this.#places.get(key);
      if (places === undefined) this.#places.set(key, [place]);
      else places.push(place);
    }
  }

  /** The sources that share something with the entry, in the order they were added. */
  near(entry: IngestedEntry): readonly ExistingSource[] {
    const serial = entrySerial(entry);
    const keys = signs(
      serial === undefined ? entryKeys(entry) : [...entryKeys(entry), serial],
      entry.fields.title,
      entryYear(entry),
      entry.fields.authors,
    );
    const places = new Set([...keys].flatMap((key) => this.#places.get(key) ?? []));
    return [...places].sort((a, b) => a - b).map((place) => this.#sources[place] as ExistingSource);
  }
}

/** What each source of a library that was read can share: an index is made for each reference that is added. */
const signsKept = new WeakMap<
  ExistingSource["source"],
  { readonly year: number | undefined; readonly authors: string; readonly keys: Set<string> }
>();
function signsOf({ source, versions, authorNames }: ExistingSource): ReadonlySet<string> {
  const year = yearOf(versions);
  const authors = (authorNames ?? []).join("\n");
  const kept = signsKept.get(source);
  if (kept !== undefined && kept.year === year && kept.authors === authors) return kept.keys;
  const keys = signs(assertionKeys(source.externalIds), source.title, year, authorNames);
  signsKept.set(source, { year, authors, keys });
  return keys;
}

/** What two works can share, each as one text. */
function signs(
  identifiers: readonly IdentifierKey[],
  title: string | undefined,
  year: number | undefined,
  authors: readonly string[] | undefined,
): Set<string> {
  const keys = new Set(
    identifiers.map(({ scheme, value, raw }) => JSON.stringify([scheme, value, raw])),
  );
  const named = emptyTitleKey(title);
  if (named.length > 0) keys.add(JSON.stringify(["title", named]));
  if (year !== undefined)
    for (const author of authors ?? [])
      keys.add(JSON.stringify(["author", year, personNameKey(author)]));
  return keys;
}

/** The words that carry a title: the short ones (of, the, de, los) are in any. */
const wordsOf = (title: string | undefined): ReadonlySet<string> =>
  new Set(
    emptyTitleKey(title)
      .split(" ")
      .filter((word) => word.length > 3),
  );

/**
 * Whether two titles share less than a third of the words of the shorter one. A group publishes several works in one year,
 * and those are not worth a question each. The third is measured: of 391 preprints and their articles in a journal, about 1 %
 * share less, and half would have lost 3 %.
 */
function sayOtherwise(left: string | undefined, right: string | undefined): boolean {
  const [one, other] = [wordsOf(left), wordsOf(right)];
  const least = Math.min(one.size, other.size);
  return least > 0 && [...one].filter((word) => other.has(word)).length < least / 3;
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
  if (
    shared >= 2 &&
    entryYearValue !== undefined &&
    sourceYear === entryYearValue &&
    !sayOtherwise(entry.fields.title, existing.source.title)
  ) {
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
  readonly existing: readonly ExistingSource[] | SourceIndex;
  readonly policy?: ResolvePolicy;
}): ResolutionDecision {
  const { entry } = input;
  const all = input.existing instanceof SourceIndex ? input.existing.near(entry) : input.existing;
  const apart = input.policy?.distinctFrom ?? [];
  const existing =
    apart.length === 0 ? all : all.filter(({ source }) => !apart.includes(source.id));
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

  // The serial: an ISSN says which journal, and the title says which work in it.
  const serial = entrySerial(entry);
  const serialMatch = serialRung(entry, existing, serial);
  if (serialMatch !== undefined) {
    return { kind: "reuse", sourceId: serialMatch.sourceId, evidence: serialMatch.evidence };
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

  // The last rung: the title, confirmed by the year. Below it there is nothing
  // left to compare, so it only reuses when exactly one source answers.
  const titleMatch = titleRung(entry, existing);
  if (titleMatch !== undefined) {
    return { kind: "reuse", sourceId: titleMatch.sourceId, evidence: titleMatch.evidence };
  }

  const candidates: CandidateMatch[] = [];
  for (const candidate of existing) {
    const { score, evidence } = candidateEvidence(entry, candidate);
    if (evidence.length === 0) continue;
    if (!evidence.includes("title-key-equal") && declareDifferentDois(entryIdentifiers, candidate))
      continue;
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
  // pending until someone decides explicitly. A serial counts only while no
  // source in that journal is held: once one is, the entry stayed pending above
  // rather than claiming there is nothing to compare it with.
  const unmatchedSerial =
    serial !== undefined && !serial.raw && sourcesCarrying(existing, serial).length === 0
      ? [serial]
      : [];
  const confident = [
    ...entryIdentifiers.filter((identifier) => !identifier.raw),
    ...unmatchedSerial,
  ];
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
