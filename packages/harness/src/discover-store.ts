/**
 * What a literature search leaves behind, shared by the Discover view and the agent's tools
 * (ADR-0013 decision 9).
 *
 * A search is a *run* with its typed queries, providers and what each provider answered. Every
 * result is a *work* kept with the entry exactly as the provider returned it, so a later import
 * goes through the library's ordinary path. A *judgment* is a person's or an agent's verdict on a
 * work's relevance to the question; the two are kept side by side and the person's wins, but the
 * agent's is never overwritten. An *expansion* is a walk along citations from seeds.
 *
 * Plain JSON files under `.kinquiria/discover/` in the project, written atomically, one file per
 * record, so the server and an agent's tool process can write without sharing memory. Nothing
 * here reads a key or the network.
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import { personActorId } from "@kinquiria/core/person";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import type { LiveCheck } from "@kinquiria/discovery";
import type { ImportFormat, IngestedEntry, IngestedFields } from "@kinquiria/library";
import {
  noticeChanges,
  recordOf,
  type Said,
  sameValue,
  type WorkChange,
} from "./discover-changes.js";
import {
  type FieldConflict,
  mergeFields,
  mergeFieldsWithConflicts,
  normalizedTitle,
} from "./discover-merge.js";
import { workspacePath } from "./pdf.js";

export const DISCOVER_DIRECTORY = layoutRelative("discover");

export const VERDICTS = ["relevant", "not_relevant", "unclear"] as const;
export type Verdict = (typeof VERDICTS)[number];
export type Packet = "titles_only" | "with_abstract" | "with_beginning";

export interface Judgment {
  readonly verdict: Verdict;
  readonly by: "person" | "agent";
  /** Which person, when it was one: `human:<name>`. Records made before 2026-12-28 do not say it. */
  readonly actor?: string;
  readonly reason?: string;
  /** What the judge saw: the title alone, or the title and the abstract. */
  readonly packet?: Packet;
  /** The model that proposed it, when the judge is an agent. */
  readonly model?: string;
  /** Agent judgments: the version (a short hash) of the screening prompt that produced it. */
  readonly promptVersion?: string;
  /** Agent judgments: the inclusion and exclusion criteria the judge was given, as it read them. */
  readonly criteria?: string;
  /** Agent judgments: the agent session that made it. Judgments stored before carry none and count for no session. */
  readonly sessionId?: string;
  readonly ts: string;
  /**
   * In a systematic review (ADR-0019, amendment of 2026-12-10: one screening record): the criterion of the protocol that
   * excluded the work, the words that show it, the page they are on when the text was read in full, whether they were
   * found there, and the version of the protocol the decision was made with.
   */
  readonly criterion?: string;
  readonly quote?: string;
  readonly page?: number;
  readonly found?: boolean;
  readonly version?: number;
}

/** A person's judgment and an agent's proposal about one work, kept beside each other. */
export interface JudgmentRecord {
  readonly key: string;
  readonly person?: Judgment;
  readonly agent?: Judgment;
  /** A review: the person looked at the agent's proposal and did not take it. */
  readonly rejected?: boolean;
  /** A review: the two decided differently and the person settled it with a reason. Both decisions stay. */
  readonly settled?: {
    readonly verdict: Verdict;
    readonly criterion?: string;
    readonly reason: string;
    readonly ts: string;
  };
}

/** Where the judgments of a review's stage are: beside Discover's own, with the same form. */
export interface JudgmentScope {
  readonly review: string;
  readonly stage: "abstract" | "full";
}

export interface FoundBy {
  readonly runId: string;
  /** 1-based position of the query in the run. */
  readonly query: number;
  readonly provider: string;
}

export interface StoredWork {
  readonly key: string;
  /** Combined description; optional only for records written before provider merging. */
  readonly fields?: IngestedFields;
  readonly providers?: readonly string[];
  readonly title?: string;
  readonly authors?: readonly string[];
  readonly year?: string;
  readonly venue?: string;
  readonly doi?: string;
  readonly doiStatus?: "unverified";
  readonly arxiv?: string;
  readonly abstract?: string;
  readonly providerId?: string;
  readonly foundBy: readonly FoundBy[];
  /** Set for a work reached by an expansion. */
  readonly reachedBy?: readonly { readonly expansionId: string }[];
  /** The entry as the provider returned it, and the payload it came from. */
  readonly entry: IngestedEntry;
  readonly format: ImportFormat;
  readonly adapterVersion: string;
  readonly payloadHash: string;
  readonly provider: string;
  readonly imported?: ImportedDestination;
  /** Earlier destinations too: importing into B must not forget a prior import into A. */
  readonly importedTo?: readonly ImportedDestination[];
  /** Providers disagreed on openAccess or retracted; the merged value is kept, the disagreement is listed. */
  readonly conflicts?: readonly FieldConflict[];
  /** The last that each source said of what is compared, and what it said differently since (ADR-0020 decision 2). */
  readonly said?: readonly Said[];
  readonly changes?: readonly WorkChange[];
  /** The DOIs it had in its source before the one it has: of a preprint, once the journal gave it another. */
  readonly formerDois?: readonly string[];
}

export interface ImportedDestination {
  readonly libraryId: string;
  readonly sourceId: string;
  readonly ts: string;
}

export interface RunQuery {
  /** The typed query text, as ADR-0008 formats it. */
  readonly query: string;
  /** What of the vocabulary its words were chosen from, as `kw:<library>/<keyword>`, `term:…` or `theme:…` (ADR-0038 decision 5). */
  readonly cites?: readonly string[];
  readonly providers: readonly string[];
  readonly yearFrom?: number;
  readonly yearTo?: number;
  readonly coverage: readonly {
    readonly provider: string;
    readonly status: string;
    /** The connector version that answered. */
    readonly connector?: string;
    /** Whether the connector had been run against the live service when it answered (ADR-0008); absent in runs kept before 2026-12-10. */
    readonly liveCheck?: LiveCheck;
    /** What the search asked this provider for. */
    readonly requested?: number;
    /** Records the provider sent. */
    readonly returned?: number;
    /** Records kept as results. */
    readonly kept?: number;
    /** `returned` minus `kept`. */
    readonly omitted?: number;
    /** Records that match in all, when the provider states it. */
    readonly total?: number;
    /** The request URLs sent (keys redacted): the query the provider received. */
    readonly requests?: readonly string[];
    readonly detail?: string;
  }[];
  /** Keys of the works this query returned, in provider order. */
  readonly keys: readonly string[];
}

export interface RejectedWork {
  readonly title?: string;
  readonly year?: string;
  readonly venue?: string;
  readonly doi: string;
  readonly provider: string;
  readonly reason: "doi_not_found";
}

export interface RunRecord {
  readonly rejected?: readonly RejectedWork[];
  /** Untrusted presentation label, never authorization or a filesystem path. */
  readonly sessionId?: string;
  readonly id: string;
  readonly ts: string;
  readonly origin: "person" | "agent";
  readonly question?: string;
  readonly queries: readonly RunQuery[];
  /** Unique works over all queries, in first-seen order. */
  readonly keys: readonly string[];
  /** Hits before merging duplicates. */
  readonly hits: number;
  readonly model?: string;
  readonly expansion?: ExpansionDeclaration;
  /** The DOI checks made for the run's works, when the run was recorded with them. */
  readonly doiChecks?: DoiChecks;
}

export interface ExpansionDeclaration {
  readonly mode: "none" | "normal-form" | "concepts";
  readonly note?: string;
}

/** What the DOI registration checks of one search or walk did. */
export interface DoiChecks {
  /** Distinct DOIs that needed a decision (not proven by a Crossref sibling). */
  readonly requested: number;
  /** Answered from the cache, no request sent. */
  readonly cached: number;
  /** Requests sent (a retry after 429 is not counted again). */
  readonly checked: number;
  /** Left unchecked because the budget of checks was spent. */
  readonly skipped: number;
  /** Still unverified after the checks: offline, cancelled, unreadable or skipped. */
  readonly unverified: number;
}

/** The open problem whose works a walk started from (ADR-0017), and what a work found is judged by. */
export interface ExpansionAbout {
  readonly problem: string;
  readonly text: string;
  readonly question: string;
}
export interface ExpansionRecord {
  readonly rejected?: readonly RejectedWork[];
  readonly id: string;
  readonly ts: string;
  readonly libraryId?: string;
  /** Absent when it started from all the references of the library. */
  readonly about?: ExpansionAbout;
  readonly direction: "references" | "citations" | "both";
  readonly depth: number;
  readonly budget: number;
  readonly used: number;
  readonly seeds: number;
  /** The years the person asked for: works outside them were read and not listed. */
  readonly yearFrom?: number;
  readonly yearTo?: number;
  /** Library DOIs left out because the walk takes at most 200 seeds. Absent when none were. */
  readonly seedsDropped?: number;
  /** Frontier works left out because a round follows at most 50. Absent when none were. */
  readonly frontierDropped?: number;
  /** The DOI registration checks of this walk. */
  readonly doiChecks?: DoiChecks;
  readonly stoppedBy: "done" | "budget" | "offline" | "error";
  readonly detail?: string;
  /** Candidates, ranked by how many seeds link to them. */
  readonly candidates: readonly {
    readonly key: string;
    /** Seeds that cite it. */
    readonly citedBy: number;
    /** The DOIs of the library's own references that cite it. Absent when none does, and in older walks. */
    readonly citedByDois?: readonly string[];
    /** Seeds it cites. */
    readonly cites: number;
    readonly depth: number;
    readonly accepted?: boolean;
  }[];
}

const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/;

/** The identity of a work across providers: DOI, then arXiv id, then title and year. */
export function workKey(fields: {
  readonly doi?: string | undefined;
  readonly arxiv?: string | undefined;
  readonly title?: string | undefined;
  readonly year?: string | undefined;
}): string {
  const doi = fields.doi
    ?.trim()
    .toLowerCase()
    .replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:)/, "");
  // arXiv's own DOI names the same work as the bare arXiv id.
  const arxivDoi = doi === undefined ? undefined : ARXIV_DOI.exec(doi)?.[1];
  if (arxivDoi !== undefined && arxivDoi !== "") return `arxiv:${arxivDoi.replace(/v\d+$/, "")}`;
  if (doi !== undefined && doi !== "") return `doi:${doi}`;
  const arxiv = fields.arxiv
    ?.trim()
    .toLowerCase()
    .replace(/^arxiv:/, "")
    .replace(/v\d+$/, "");
  if (arxiv !== undefined && arxiv !== "") return `arxiv:${arxiv}`;
  const title = normalizedTitle(fields.title);
  return `title:${title}|${fields.year ?? ""}`;
}

const fileOf = (key: string): string =>
  `${createHash("sha256").update(key).digest("hex").slice(0, 24)}.json`;

let held: { readonly workspace: string; readonly path: string } | undefined;
function root(workspace: string): string {
  return held?.workspace === workspace ? held.path : workspacePath(workspace, DISCOVER_DIRECTORY);
}
/** One piece of work with the folder checked once at its start: many records, each with several files, walked it for each. */
function inStore<T>(workspace: string, work: () => T): T {
  if (held !== undefined) return work();
  held = { workspace, path: root(workspace) };
  try {
    return work();
  } finally {
    held = undefined;
  }
}

const writeJson = (path: string, value: unknown): void => writeWhole(path, jsonText(value));

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}

function listJson<T>(directory: string): T[] {
  let names: string[];
  try {
    names = readdirSync(directory).filter((name) => name.endsWith(".json"));
  } catch {
    return [];
  }
  const records: T[] = [];
  for (const name of names.sort()) {
    const record = readJson<T>(join(directory, name));
    if (record !== undefined) records.push(record);
  }
  return records;
}

/**
 * Take the next id of a record kind, `D-0001`: one more than the highest on disk, claimed with an
 * exclusive create so two writers never share it. The empty claim is replaced by the record's write.
 */
function nextId(directory: string, prefix: string): string {
  mkdirSync(directory, { recursive: true });
  for (;;) {
    const id = highestId(directory, prefix);
    try {
      writeFileSync(join(directory, `${id}.json`), "", { flag: "wx" });
      return id;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

function highestId(directory: string, prefix: string): string {
  let highest = 0;
  try {
    for (const name of readdirSync(directory)) {
      const number = /^[A-Z]-(\d+)\.json$/.exec(name)?.[1];
      if (number !== undefined && name.startsWith(`${prefix}-`))
        highest = Math.max(highest, Number(number));
    }
  } catch {
    // an empty store has no directory yet
  }
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
}

// The DOI verifier uses the store's ordinary confined paths and atomic JSON writes.
export interface DoiCache {
  readonly status: "valid" | "not_found";
  readonly ts: number;
}
export function readDoiCache(workspace: string, doi: string): DoiCache | undefined {
  return readJson<DoiCache>(join(root(workspace), "doi", fileOf(doi)));
}
export function writeDoiCache(workspace: string, doi: string, cache: DoiCache): void {
  writeJson(join(root(workspace), "doi", fileOf(doi)), cache);
}

// ---- works ----

export function readWork(workspace: string, key: string): StoredWork | undefined {
  const direct = readJson<StoredWork>(join(root(workspace), "works", fileOf(key)));
  if (direct !== undefined) return direct;
  // Works stored before 2026-12 keyed an arXiv DOI as `doi:10.48550/arxiv.<id>`: find them by the new key and back.
  const bare = /^arxiv:(.+)$/.exec(key)?.[1];
  const legacy = ARXIV_DOI.exec(/^doi:(.+)$/.exec(key)?.[1] ?? "")?.[1];
  const other = bare !== undefined ? `doi:10.48550/arxiv.${bare}` : legacy && `arxiv:${legacy}`;
  return other ? readJson<StoredWork>(join(root(workspace), "works", fileOf(other))) : undefined;
}

/** Older callers supplied summary fields separately from an incomplete ingested description. */
function fieldsOf(work: Omit<StoredWork, "key" | "foundBy">): IngestedFields {
  return mergeFields(work.fields ?? work.entry.fields, {
    ...Object.fromEntries(
      (["title", "authors", "year", "doi", "arxiv", "abstract", "providerId"] as const).flatMap(
        (field) => (work[field] === undefined ? [] : [[field, work[field]]]),
      ),
    ),
    ...(work.venue === undefined ? {} : { container: work.venue }),
  });
}

/** Alias buckets retain collisions: a shared title must never redirect a conflicting DOI. */
function identifiers(fields: IngestedFields): string[] {
  const keys: string[] = [];
  if (fields.doi?.trim()) keys.push(workKey({ doi: fields.doi }));
  if (fields.arxiv?.trim()) keys.push(workKey({ arxiv: fields.arxiv }));
  const title = normalizedTitle(fields.title);
  if (title.length >= 12) {
    keys.push(`title:${title}|${fields.year?.trim() ?? ""}`);
    // Broad title index is queried even for dated works, but compatibility below checks the year.
    keys.push(`title:${title}|`);
  }
  return [...new Set(keys)];
}
function aliasKeys(workspace: string, alias: string): string[] {
  return readJson<{ keys: string[] }>(join(root(workspace), "aliases", fileOf(alias)))?.keys ?? [];
}
/** The number a source gives to a work, as one more name of it. */
const recordAlias = (provider: string, fields: IngestedFields): string[] => {
  const record = recordOf(provider, fields);
  return record === "" ? [] : [`record:${provider}:${record}`];
};
function rememberAliases(workspace: string, key: string, names: readonly string[]): void {
  for (const alias of new Set(names)) {
    const keys = aliasKeys(workspace, alias);
    if (!keys.includes(key))
      writeJson(join(root(workspace), "aliases", fileOf(alias)), { alias, keys: [...keys, key] });
  }
}
function compatibleDoi(a: IngestedFields, b: IngestedFields): boolean {
  return !a.doi?.trim() || !b.doi?.trim() || workKey({ doi: a.doi }) === workKey({ doi: b.doi });
}
/** A DOI that the work had before its source gave it the one of the journal. */
const hadDoi = (work: StoredWork, { doi }: IngestedFields): boolean =>
  doi !== undefined &&
  (work.formerDois ?? []).some((former) => workKey({ doi: former }) === workKey({ doi }));
/**
 * Stores of before the aliases have works without them: they are all read once, without changing their keys, and a mark
 * beside the aliases says so. Reading them for every new work made keeping a search slower with each one kept.
 */
function indexWorks(workspace: string): void {
  // Another name for each kind of alias that is added: the works of before are read once more.
  const mark = join(root(workspace), "aliases", "indexed-2");
  if (existsSync(mark)) return;
  for (const work of listJson<StoredWork>(join(root(workspace), "works")))
    rememberAliases(workspace, work.key, [
      ...identifiers(fieldsOf(work)),
      ...recordAlias(work.provider, work.entry.fields),
    ]);
  mkdirSync(join(mark, ".."), { recursive: true });
  writeFileSync(mark, "");
}
/**
 * Resolve identifiers first, then the number that `provider` gives it: a preprint that a journal published has another DOI
 * and is the same record. Use a title only when it identifies exactly one compatible work.
 */
function resolveWork(
  workspace: string,
  fields: IngestedFields,
  provider?: string,
): StoredWork | undefined {
  const aliases = identifiers(fields);
  indexWorks(workspace);
  const candidates = new Map<string, StoredWork>();
  for (const alias of aliases) {
    for (const key of [alias, ...aliasKeys(workspace, alias)]) {
      const work = readWork(workspace, key);
      if (work) candidates.set(key, work);
    }
  }
  const eligible = [...candidates.values()].filter(
    (work) => compatibleDoi(fields, fieldsOf(work)) || hadDoi(work, fields),
  );
  for (const alias of aliases.filter((key) => !key.startsWith("title:"))) {
    const matches = eligible.filter(
      (work) =>
        identifiers(fieldsOf(work)).includes(alias) ||
        aliasKeys(workspace, alias).includes(work.key),
    );
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) return undefined;
  }
  for (const alias of provider === undefined ? [] : recordAlias(provider, fields)) {
    const [only, ...others] = aliasKeys(workspace, alias).flatMap(
      (key) => readWork(workspace, key) ?? [],
    );
    if (only !== undefined && others.length === 0) return only;
  }
  const title = normalizedTitle(fields.title);
  if (title.length < 12) return undefined;
  const matches = eligible.filter((work) => {
    const known = fieldsOf(work);
    return (
      normalizedTitle(known.title) === title &&
      (!fields.year?.trim() || !known.year?.trim() || fields.year.trim() === known.year.trim())
    );
  });
  return matches.length === 1 ? matches[0] : undefined;
}

/** The work of the store that these fields describe, by its identifiers or its title. */
export const findWork = (workspace: string, fields: IngestedFields): StoredWork | undefined =>
  resolveWork(workspace, fields);

/** Save merged descriptions beside the first immutable entry and provenance. */
export const saveWork = (workspace: string, work: StoredWork): StoredWork =>
  inStore(workspace, () => saveInStore(workspace, work));

/** `asked`: when the source answered with this record. Then it is compared with what the source said before. */
function saveInStore(workspace: string, work: StoredWork, asked?: string): StoredWork {
  const incoming = fieldsOf(work);
  const direct = readWork(workspace, work.key);
  const sameEntry =
    direct?.provider === work.provider &&
    direct.entry.rawHash === work.entry.rawHash &&
    compatibleDoi(incoming, fieldsOf(direct));
  const earlier =
    resolveWork(workspace, incoming, work.provider) ?? (sameEntry ? direct : undefined);
  let key = earlier?.key ?? work.key;
  // Empty/short/ambiguous titles cannot identify a work, even if workKey collides.
  if (earlier === undefined) {
    let suffix = 2;
    while (readWork(workspace, key) !== undefined) key = `${work.key}#${suffix++}`;
  }
  const combined =
    earlier === undefined
      ? mergeFieldsWithConflicts({}, incoming)
      : mergeFieldsWithConflicts(fieldsOf(earlier), incoming, {
          a: (earlier.providers ?? [earlier.provider]).join("+"),
          b: work.provider,
        });
  const noticed =
    asked === undefined ? undefined : noticeChanges(earlier, work, work.entry.fields, asked);
  const fields = { ...combined.fields };
  // What is shown came from one source: when that source says otherwise now, it is shown as it is now.
  for (const { field, was, now } of noticed?.fresh ?? [])
    if (field !== "retracted" && was !== undefined && sameValue(field, fields[field] ?? "", was))
      (fields as Record<string, unknown>)[field] = now;
  // Known by the number of its source and with another DOI: a journal published it. One it had before is no news.
  const former =
    earlier !== undefined &&
    !compatibleDoi(incoming, fieldsOf(earlier)) &&
    !hadDoi(earlier, incoming)
      ? fieldsOf(earlier).doi
      : undefined;
  if (former !== undefined) (fields as Record<string, unknown>).doi = incoming.doi;
  const conflicts = [...(earlier?.conflicts ?? [])];
  for (const found of combined.conflicts) {
    const at = conflicts.findIndex((item) => item.field === found.field);
    const known = at < 0 ? [] : (conflicts[at]?.values ?? []);
    const said = [...(conflicts[at]?.said ?? [])];
    for (const item of found.said ?? [])
      if (!said.some((s) => s.provider === item.provider && s.value === item.value))
        said.push(item);
    const entry: FieldConflict = {
      field: found.field,
      values: [...new Set([...known, ...found.values])],
      ...(said.length > 0 ? { said } : {}),
    };
    if (at < 0) conflicts.push(entry);
    else conflicts[at] = entry;
  }
  const merged: StoredWork = {
    ...(earlier ?? work),
    key,
    fields,
    providers: [
      ...new Set([
        ...(earlier?.providers ?? (earlier ? [earlier.provider] : [])),
        ...(work.providers ?? []),
        work.provider,
      ]),
    ],
    ...Object.fromEntries(
      (["title", "authors", "year", "doi", "arxiv", "abstract", "providerId"] as const).flatMap(
        (field) => (fields[field] === undefined ? [] : [[field, fields[field]]]),
      ),
    ),
    ...(fields.container === undefined ? {} : { venue: fields.container }),
    ...(noticed === undefined ? {} : { said: noticed.said }),
    ...(former !== undefined ? { formerDois: [...(earlier?.formerDois ?? []), former] } : {}),
    ...(noticed === undefined || noticed.changes.length === 0 ? {} : { changes: noticed.changes }),
    foundBy: [
      ...(earlier?.foundBy ?? []),
      ...work.foundBy.filter(
        (item) =>
          !earlier?.foundBy.some(
            (known) =>
              known.runId === item.runId &&
              known.query === item.query &&
              known.provider === item.provider,
          ),
      ),
    ],
    reachedBy: [
      ...(earlier?.reachedBy ?? []),
      ...(work.reachedBy ?? []).filter(
        (item) => !earlier?.reachedBy?.some((known) => known.expansionId === item.expansionId),
      ),
    ],
  };
  if (conflicts.length > 0) (merged as { conflicts?: unknown }).conflicts = conflicts;
  // A fresh registry or Crossref answer supersedes an earlier unverified status.
  if (work.doiStatus === undefined) delete (merged as { doiStatus?: unknown }).doiStatus;
  else (merged as { doiStatus?: unknown }).doiStatus = work.doiStatus;
  writeJson(join(root(workspace), "works", fileOf(key)), merged);
  rememberAliases(workspace, key, [
    ...identifiers(incoming),
    ...identifiers(fields),
    ...recordAlias(work.provider, work.entry.fields),
  ]);
  return merged;
}

export function markImported(
  workspace: string,
  key: string,
  imported: { readonly libraryId: string; readonly sourceId: string; readonly ts: string },
): void {
  const work = readWork(workspace, key);
  if (work === undefined) return;
  const destinations = [
    ...(work.importedTo ?? []),
    ...(work.imported === undefined ? [] : [work.imported]),
  ];
  const byLibrary = new Map(destinations.map((item) => [item.libraryId, item]));
  byLibrary.set(imported.libraryId, imported);
  writeJson(join(root(workspace), "works", fileOf(key)), {
    ...work,
    imported,
    importedTo: [...byLibrary.values()],
  });
}

// ---- runs ----

export interface NewRun {
  readonly rejected?: readonly RejectedWork[];
  readonly ts: string;
  readonly sessionId?: string;
  readonly origin: "person" | "agent";
  readonly question?: string;
  readonly model?: string;
  readonly expansion?: ExpansionDeclaration;
  readonly doiChecks?: DoiChecks;
  readonly queries: readonly (Omit<RunQuery, "keys"> & {
    readonly works: readonly Omit<StoredWork, "foundBy" | "key">[];
  })[];
}

/** Validate a presentation label before any network request or store mutation. */
export function validateRunSessionId(sessionId: unknown): void {
  if (
    sessionId !== undefined &&
    (typeof sessionId !== "string" || !/^s\d+$/.test(sessionId) || sessionId.trim() !== sessionId)
  )
    throw new Error("sessionId must match /^s\\d+$/");
}

// ---- session constraints ----

/**
 * What the person asked of one agent session (`discover.ask`): the server writes it, the agent's tools read it.
 * The session id is a LABEL, not authorization: whoever can write the project's discover directory can write
 * this file, and a tool call that names another id simply gets that session's constraints or none. What the file
 * does is stop an agent from drifting from what the person asked, not defend against a hostile one.
 */
export interface SessionConstraints {
  readonly yearFrom?: number;
  readonly yearTo?: number;
  readonly providers?: readonly string[];
  /** Works to ask of each provider in each query. */
  readonly limit?: number;
  /** Most works the session may have screened in all; absent or 0 means no cap. */
  readonly screenLimit?: number;
  /** The person's inclusion and exclusion criteria, each bounded by `MAX_CRITERIA`. */
  readonly include?: string;
  readonly exclude?: string;
}
export const MAX_CRITERIA = 1000;

const sessionFile = (workspace: string, sessionId: string): string => {
  validateRunSessionId(sessionId);
  return join(root(workspace), "sessions", `${sessionId}.json`);
};

export function writeSessionConstraints(
  workspace: string,
  sessionId: string,
  constraints: SessionConstraints,
): void {
  for (const text of [constraints.include, constraints.exclude])
    if (text !== undefined && (typeof text !== "string" || text.length > MAX_CRITERIA))
      throw new Error(`criteria must be text of at most ${MAX_CRITERIA} characters`);
  writeJson(sessionFile(workspace, sessionId), constraints);
}

/** The constraints stored for a session; none (today's behaviour) when absent or unreadable. */
export function readSessionConstraints(
  workspace: string,
  sessionId: string | undefined,
): SessionConstraints | undefined {
  if (sessionId === undefined) return undefined;
  return readJson<SessionConstraints>(sessionFile(workspace, sessionId));
}

/** Record a run and its works. Works found by several providers or queries are merged. */
/** How much the first places of a list weigh over the next ones, as the method was published (Cormack et al., 2009). */
const RANK_WEIGHT = 60;

/**
 * Crossref gives the records with any of the words and not with all of them, so a place in its list says less. With half
 * the weight, the first 100 works of an agent's search held 33 studies of a published review and not 25 (ADR-0021).
 */
const LIST_WEIGHT: Readonly<Record<string, number>> = { crossref: 0.5 };

/**
 * One order for the works of several answers, by reciprocal rank fusion: first what many searches and databases give, and
 * give early. One answer after another would leave the last ones unread, since a person or an agent reads from the top.
 */
export function joinedOrder(
  lists: readonly { readonly provider?: string; readonly keys: readonly string[] }[],
): string[] {
  const weight = new Map<string, number>();
  for (const { provider = "", keys } of lists)
    for (const [at, key] of keys.entries())
      weight.set(
        key,
        (weight.get(key) ?? 0) + (LIST_WEIGHT[provider] ?? 1) / (RANK_WEIGHT + at + 1),
      );
  return [...weight].sort((a, b) => b[1] - a[1]).map(([key]) => key);
}

export const recordRun = (workspace: string, input: NewRun): RunRecord =>
  inStore(workspace, () => recordInStore(workspace, input));

function recordInStore(workspace: string, input: NewRun): RunRecord {
  validateRunSessionId(input.sessionId);
  const directory = join(root(workspace), "runs");
  const id = nextId(directory, "D");
  const lists: { provider: string; keys: string[] }[] = [];
  let hits = 0;
  const queries: RunQuery[] = input.queries.map((query, index) => {
    const keys: string[] = [];
    const byProvider = new Map<string, string[]>();
    for (const found of query.works) {
      hits += 1;
      const { key } = saveInStore(
        workspace,
        {
          ...found,
          key: workKey(fieldsOf(found)),
          foundBy: [{ runId: id, query: index + 1, provider: found.provider }],
        },
        input.ts,
      );
      if (!keys.includes(key)) keys.push(key);
      const list = byProvider.get(found.provider) ?? [];
      byProvider.set(found.provider, list);
      if (!list.includes(key)) list.push(key);
    }
    for (const [provider, own] of byProvider) lists.push({ provider, keys: own });
    const { works: _works, ...rest } = query;
    return { ...rest, keys };
  });
  const run: RunRecord = {
    id,
    ts: input.ts,
    origin: input.origin,
    ...(input.rejected === undefined ? {} : { rejected: input.rejected }),
    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
    ...(input.question === undefined ? {} : { question: input.question }),
    queries,
    keys: joinedOrder(lists),
    hits,
    ...(input.model === undefined ? {} : { model: input.model }),
    ...(input.expansion === undefined ? {} : { expansion: input.expansion }),
    ...(input.doiChecks === undefined ? {} : { doiChecks: input.doiChecks }),
  };
  writeJson(join(directory, `${id}.json`), run);
  return run;
}

export const readRun = (workspace: string, id: string): RunRecord | undefined =>
  /^D-\d{4,}$/.test(id)
    ? readJson<RunRecord>(join(root(workspace), "runs", `${id}.json`))
    : undefined;

/** Newest first. */
export const listRuns = (workspace: string): RunRecord[] =>
  listJson<RunRecord>(join(root(workspace), "runs")).reverse();

// ---- judgments ----

const judgmentsOf = (workspace: string, scope?: JudgmentScope): string =>
  scope === undefined
    ? join(root(workspace), "judgments")
    : join(systematicFolder(workspace, scope.review), scope.stage);

export function readJudgment(
  workspace: string,
  key: string,
  scope?: JudgmentScope,
): JudgmentRecord | undefined {
  return readJson<JudgmentRecord>(join(judgmentsOf(workspace, scope), fileOf(key)));
}

/** All judgments, by key. */
export function allJudgments(
  workspace: string,
  scope?: JudgmentScope,
): Map<string, JudgmentRecord> {
  return new Map(
    listJson<JudgmentRecord>(judgmentsOf(workspace, scope)).map((record) => [record.key, record]),
  );
}

/** Record a judgment in its own slot. A person's judgment never replaces an agent's, and the reverse. */
export function judge(
  workspace: string,
  key: string,
  judgment: Omit<Judgment, "ts"> & { readonly ts: string },
  scope?: JudgmentScope,
): JudgmentRecord {
  const earlier = readJudgment(workspace, key, scope);
  // A new decision of either starts the comparison again: what was rejected or settled was about the earlier pair.
  const next: JudgmentRecord = {
    key,
    ...(earlier?.person === undefined ? {} : { person: earlier.person }),
    ...(earlier?.agent === undefined ? {} : { agent: earlier.agent }),
    [judgment.by]: judgment.by === "person" ? { ...judgment, actor: personActorId() } : judgment,
  };
  writeJson(join(judgmentsOf(workspace, scope), fileOf(key)), next);
  return next;
}

/** A review: what the person did with a pair of decisions, kept with both of them. */
export function markJudgment(
  workspace: string,
  key: string,
  scope: JudgmentScope,
  mark: Pick<JudgmentRecord, "rejected" | "settled">,
): JudgmentRecord {
  const earlier = readJudgment(workspace, key, scope);
  if (earlier === undefined) throw new Error(`no decision about ${key}`);
  const next: JudgmentRecord = { ...earlier, ...mark };
  writeJson(join(judgmentsOf(workspace, scope), fileOf(key)), next);
  return next;
}

// ---- works the agent proposes to add, for what the library does not say ----

/** What the agent proposes to add to the library, and what the person did with it. */
export interface ProposedWorks {
  readonly id: string;
  readonly ts: string;
  /** What the library does not say, in the words of the conversation. */
  readonly gap: string;
  readonly works: readonly {
    readonly key: string;
    readonly reason: string;
    /** What the agent had read of it when it proposed it. */
    readonly packet: Judgment["packet"];
  }[];
  readonly model?: string;
  readonly decision?: {
    readonly status: "accepted" | "rejected";
    readonly ts: string;
    /** The works that were added, and the library they are in. */
    readonly keys?: readonly string[];
    readonly libraryId?: string;
  };
}
const proposedFile = (workspace: string, id: string): string =>
  join(root(workspace), "proposed", `${id}.json`);

export const readProposedWorks = (workspace: string, id: string): ProposedWorks | undefined =>
  /^W-[0-9a-f]{8}$/.test(id) ? readJson<ProposedWorks>(proposedFile(workspace, id)) : undefined;

export function saveProposedWorks(
  workspace: string,
  proposed: Omit<ProposedWorks, "id" | "decision">,
): ProposedWorks {
  const record = { id: `W-${randomBytes(4).toString("hex")}`, ...proposed };
  writeJson(proposedFile(workspace, record.id), record);
  return record;
}

export function decideProposedWorks(
  workspace: string,
  id: string,
  decision: NonNullable<ProposedWorks["decision"]>,
): ProposedWorks {
  const proposed = readProposedWorks(workspace, id);
  if (proposed === undefined) throw new Error(`no proposal ${id}`);
  const next = { ...proposed, decision };
  writeJson(proposedFile(workspace, id), next);
  return next;
}

// ---- what a systematic review keeps beside the judgments (systematic-store.ts) ----

/** The folder of one review. Its id is checked: it becomes a file name. */
export function systematicFolder(workspace: string, review: string): string {
  if (!/^V-\d{4,}$/.test(review)) throw new Error(`not a review: ${review}`);
  return join(root(workspace), "systematic", review);
}
export const systematicRoot = (workspace: string): string => join(root(workspace), "systematic");
/** The store's own way of keeping records, for the files of a review. */
export const storeFiles = { read: readJson, write: writeJson, list: listJson, nameOf: fileOf };
/** The next id of a review, claimed as the other records claim theirs. */
export function nextSystematicId(workspace: string): string {
  const directory = systematicRoot(workspace);
  mkdirSync(directory, { recursive: true });
  let highest = 0;
  for (const name of readdirSync(directory)) {
    const number = /^V-(\d+)$/.exec(name)?.[1];
    if (number !== undefined) highest = Math.max(highest, Number(number));
  }
  for (;;) {
    const id = `V-${String(++highest).padStart(4, "0")}`;
    try {
      mkdirSync(join(directory, id));
      return id;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

/** The works of `sessionId`'s runs whose agent judgment was made in that session (not in another one). */
export function screenedInSession(
  workspace: string,
  sessionId: string,
  runs: readonly { readonly sessionId?: string; readonly keys: readonly string[] }[] = listRuns(
    workspace,
  ),
  judgments: ReadonlyMap<string, JudgmentRecord> = allJudgments(workspace),
): Set<string> {
  const screened = new Set<string>();
  for (const run of runs)
    if (run.sessionId === sessionId)
      for (const key of run.keys)
        if (judgments.get(key)?.agent?.sessionId === sessionId) screened.add(key);
  return screened;
}

/** The verdict that counts: the person's, else the agent's proposal, else none. */
export function effective(record: JudgmentRecord | undefined): Judgment | undefined {
  return record?.person ?? record?.agent;
}

// ---- expansions ----

export function recordExpansion(
  workspace: string,
  input: Omit<ExpansionRecord, "id">,
): ExpansionRecord {
  const directory = join(root(workspace), "expansions");
  const record: ExpansionRecord = { id: nextId(directory, "E"), ...input };
  writeJson(join(directory, `${record.id}.json`), record);
  return record;
}

export const readExpansion = (workspace: string, id: string): ExpansionRecord | undefined =>
  /^E-\d{4,}$/.test(id)
    ? readJson<ExpansionRecord>(join(root(workspace), "expansions", `${id}.json`))
    : undefined;

export const listExpansions = (workspace: string): ExpansionRecord[] =>
  listJson<ExpansionRecord>(join(root(workspace), "expansions")).reverse();

/** Mark a candidate of an expansion as accepted: a seed for the next round. */
export function acceptCandidateOf(workspace: string, expansionId: string, key: string): boolean {
  const record = readExpansion(workspace, expansionId);
  if (record === undefined || !record.candidates.some((candidate) => candidate.key === key))
    return false;
  writeJson(join(root(workspace), "expansions", `${expansionId}.json`), {
    ...record,
    candidates: record.candidates.map((candidate) =>
      candidate.key === key ? { ...candidate, accepted: true } : candidate,
    ),
  });
  return true;
}

// ---- saved searches ----

export interface SavedSearch {
  readonly id: string;
  readonly name: string;
  readonly query: string;
  /** What of the vocabulary its words were chosen from, as `kw:<library>/<keyword>`, `term:…` or `theme:…` (ADR-0038 decision 5). */
  readonly cites?: readonly string[];
  readonly providers: readonly string[];
  readonly yearFrom?: number;
  readonly yearTo?: number;
  readonly lastRunId?: string;
  readonly count?: number;
  /** The new works the person has not opened yet. */
  readonly newCount?: number;
  /** The works that a source describes otherwise now, and the person has not opened yet. */
  readonly changedCount?: number;
  /** New works are looked for every week, while the application is open (ADR-0020, ADR-0074 decision 7). */
  readonly weekly?: boolean;
  /** The last time it was run and every source answered. */
  readonly checkedAt?: string;
  /** The last time it was run and some source did not answer; gone once all of them do. */
  readonly failure?: { readonly at: string; readonly reason: string };
  readonly ts: string;
}

type SavedRecord = SavedSearch & { readonly removed?: boolean };
const savedPath = (workspace: string, id: string) => join(root(workspace), "saved", `${id}.json`);

export function readSavedSearch(workspace: string, id: string): SavedSearch | undefined {
  if (!/^S-\d{4,}$/.test(id)) return undefined;
  const record = readJson<SavedRecord>(savedPath(workspace, id));
  return record?.removed ? undefined : record;
}

export function listSavedSearches(workspace: string): SavedSearch[] {
  return listJson<SavedRecord>(join(root(workspace), "saved")).filter((record) => !record.removed);
}

export function saveSavedSearch(workspace: string, input: Omit<SavedSearch, "id">): SavedSearch {
  const record = { ...input, id: nextId(join(root(workspace), "saved"), "S") };
  writeJson(savedPath(workspace, record.id), record);
  return record;
}

export function updateSavedSearch(
  workspace: string,
  id: string,
  /** What changed; a field that is `undefined` is taken away. */
  result: { readonly [K in keyof Omit<SavedSearch, "id" | "ts">]?: SavedSearch[K] | undefined },
): SavedSearch | undefined {
  const record = readSavedSearch(workspace, id);
  if (record === undefined) return undefined;
  const next = JSON.parse(JSON.stringify({ ...record, ...result })) as SavedSearch;
  writeJson(savedPath(workspace, id), next);
  return next;
}

/** Keep a tombstone so removing the last search never reuses its id. */
export function removeSavedSearch(workspace: string, id: string): boolean {
  const record = readSavedSearch(workspace, id);
  if (record === undefined) return false;
  writeJson(savedPath(workspace, id), { ...record, removed: true });
  return true;
}

// ---- summary ----

export interface RelevanceCounts {
  readonly relevant: number;
  readonly notRelevant: number;
  readonly unclear: number;
  readonly byPerson: number;
  readonly byAgent: number;
}

/** What the status bar says: relevant works by who judged them. */
export function relevanceCounts(workspace: string): RelevanceCounts {
  let relevant = 0;
  let notRelevant = 0;
  let unclear = 0;
  let byPerson = 0;
  let byAgent = 0;
  for (const record of allJudgments(workspace).values()) {
    const decided = effective(record);
    if (decided === undefined) continue;
    if (decided.verdict === "relevant") {
      relevant += 1;
      if (decided.by === "person") byPerson += 1;
      else byAgent += 1;
    } else if (decided.verdict === "not_relevant") notRelevant += 1;
    else unclear += 1;
  }
  return { relevant, notRelevant, unclear, byPerson, byAgent };
}
