/**
 * Reading the ledger's claims for a person (ADR-0056 decision 9, B1): what each claim is, what has been checked on it
 * and how the evidence stands. Read-only: nothing here writes, and a ledger that is not there reads as no claims.
 *
 * No overall score exists (ADR-0001). A claim shows one state per check dimension, and a dimension's state is the least
 * certain outcome among the subjects that were checked on it (the claim and each of its evidence links), counting a
 * check that no longer applies to its subject's current revision as `not_run`.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  ALL_CHECK_DIMENSIONS,
  type CheckDimension,
  type CheckOutcome,
  type CheckRecord,
  type EntityRef,
} from "@kinquiria/core";
import { isPlainObject } from "@kinquiria/core/guards";
import {
  COMPARED,
  type DamagedClaim,
  damagedClaims,
  falseIfOf,
  recordedBytes,
} from "./claim-writes.js";
import { type ClaimComment, type ClaimSearch, commentsOf, searchesOf } from "./comments.js";
import { type Compared, type DraftEvidence, wordsHash } from "./drafts.js";
import { type AdmittedHistory, type FileLedger, type IndexedEntity, sha256Hex } from "./engine.js";

export type ClaimStatus = "promoted" | "draft";

import {
  type IdentityEvent,
  joinsInForce,
  orderedIdentityEvents,
  validateIdentityEvent,
} from "./identity.js";
import { readRecord } from "./read-record.js";

/** What a claim stands for on one dimension, or `not_run` when nothing applicable was checked. */
export type DimensionStates = Readonly<Record<CheckDimension, CheckOutcome>>;

export interface ClaimRow {
  readonly id: string;
  readonly text: string;
  /** The declared reading of the claim, absent when it declares none. */
  readonly scope?: string;
  readonly status: ClaimStatus;
  /** Who staged a draft, from the check it carries; absent for a draft that names nobody and for a promoted claim. */
  readonly drafter?: string;
  /** The claim file's revision number: `r1` is the first admitted version. A draft is `1`. */
  readonly revision: number;
  readonly states: DimensionStates;
  /** It rests on a source that was retracted, directly or through a result. */
  readonly retracted: boolean;
  /** Some of its evidence is numbers that were read from a drawing (ADR-0084 decision 6). It is no failed check. */
  readonly estimated: boolean;
  /** Evidence links by relation; links that only mention the claim are in neither count. */
  readonly supporting: number;
  readonly refuting: number;
  /** The newest check on the claim or its evidence, with when it was admitted. */
  readonly last?: { readonly dimension: CheckDimension; readonly by: string; readonly at: string };
  /** What waits for an answer and what there is in all: comments, and checks that failed. */
  readonly findings: { readonly open: number; readonly total: number };
}

export interface EvidenceLine {
  readonly id: string;
  readonly relation: string;
  readonly target: EntityRef & {
    readonly title?: string;
    readonly retracted?: true;
    /** Of a result of the person: the kept file, what made it, and whether its numbers are an estimate. */
    readonly file?: string;
    readonly from?: string;
    readonly estimate?: true;
    /** Of a theorem of the person: what it states, the definitions it is written with, and their hash. */
    readonly proof?: {
      readonly states: string;
      readonly terms: readonly string[];
      readonly meaning: string;
    };
  };
  /** Whether a person found that a theorem states what the claim says, as both are now. */
  readonly compared?: Pick<Compared, "outcome" | "reason" | "by"> & { readonly at?: string };
  /** The page of a PDF locator, when the locator has one. */
  readonly page?: string;
  /** The quoted passage, evidence of misplacement when it is not where the locator says (ADR-0006). */
  readonly quote?: string;
  /** The locator-validity result for this link at its current revision. */
  readonly validity: { readonly outcome: CheckOutcome; readonly reason?: string };
}

export interface CheckLine {
  readonly id: string;
  readonly dimension: CheckDimension;
  readonly subject: EntityRef;
  readonly outcome: CheckOutcome;
  readonly reason: string;
  readonly limitations: readonly string[];
  readonly procedure: string;
  readonly by: string;
  /** The check was made by a model (the record names one), not by a person or a deterministic tool. */
  readonly byAgent: boolean;
  readonly exposure: string;
  /** Whether it examined the subject's current revision with unchanged inputs. A stale result is history. */
  readonly current: boolean;
  /** The version of the claim it examined; absent for a check on the evidence. */
  readonly revision?: number;
  readonly at?: string;
}

const falseIf = ({ falsifiableBy }: Record<string, unknown>): { falseIf?: string } => {
  const said = falseIfOf(falsifiableBy);
  return said === undefined ? {} : { falseIf: said };
};

/** One version of a claim, oldest first. */
export interface ClaimVersion {
  readonly revision: number;
  readonly by: string;
  readonly at: string;
}

/** What claims rest on, one record: a source, a run or a result. */
export interface ClaimBasis {
  readonly id: string;
  readonly name: string;
  readonly claims: readonly string[];
  /** A source: it was marked as retracted, and by whom. */
  readonly retracted?: { readonly by: string; readonly reason: string };
  /** A run: what repeating it gave. */
  readonly repeated?: CheckOutcome;
  /** A result: the run it came from. */
  readonly madeBy?: string;
}

export interface FindingLine {
  readonly id: string;
  readonly dimension: CheckDimension;
  readonly by: string;
  readonly byAgent: boolean;
  readonly reason: string;
  readonly status: "open" | "addressed" | "confirmed";
  readonly at?: string;
  /** The revision numbers the lifecycle is known at; absent when revision order cannot be established. */
  readonly raisedOn?: number;
  readonly confirmedOn?: number;
}

export interface ClaimDetail extends ClaimRow {
  readonly questionIds: readonly string[];
  readonly evidence: readonly EvidenceLine[];
  readonly checks: readonly CheckLine[];
  readonly findingList: readonly FindingLine[];
  readonly comments: readonly ClaimComment[];
  /** Where people looked for what is against it, oldest first. */
  readonly searches: readonly ClaimSearch[];
  /** What would show that it is false; absent when nobody wrote it. */
  readonly falseIf?: string;
  readonly versions: readonly ClaimVersion[];
  /** A draft: when its file was staged. */
  readonly stagedAt?: string;
}

/** What happened under an accepted claim since it was accepted, and when a person last checked it. */
export interface ClaimSince {
  readonly id: string;
  /** The last check of a person, on the claim or on its evidence. */
  readonly looked?: string;
  /** When a source it rests on, directly or through a result, was last marked as retracted. */
  readonly retractedAt?: string;
  /** When some of its evidence was looked for and was not where it was. */
  readonly lostAt?: string;
  /** The kept files its results are. */
  readonly files: readonly string[];
  /** The theorems it rests on, with what each one meant when it was taken. */
  readonly proofs: readonly {
    readonly file: string;
    readonly name: string;
    readonly meaning: string;
  }[];
}

export interface ClaimCounts {
  readonly claims: number;
  readonly byStatus: Readonly<Record<ClaimStatus, number>>;
  /** Per dimension, how many claims are in each state. */
  readonly byDimension: Readonly<Record<CheckDimension, Readonly<Record<CheckOutcome, number>>>>;
  readonly withOpenFindings: number;
  readonly openFindings: number;
  /** Claims with a `fail` or an `inconclusive` on any dimension. */
  readonly refutedOrInconclusive: number;
  /** Every entity of the ledger by kind: the Kind filter of the Ledger page. */
  readonly byKind: Readonly<Record<string, number>>;
}

const OUTCOMES: readonly CheckOutcome[] = ["pass", "fail", "inconclusive", "not_run"];
/** A ledger larger than this is read as far as this and no further; the reading says so. */
export const MAX_CLAIMS = 500;

/** The least certain of the outcomes: a failure, then an inconclusive result, then a pass; a mix of pass and not run is inconclusive. */
function combine(outcomes: readonly CheckOutcome[]): CheckOutcome {
  if (outcomes.length === 0) return "not_run";
  if (outcomes.includes("fail")) return "fail";
  if (outcomes.includes("inconclusive")) return "inconclusive";
  const passes = outcomes.filter((outcome) => outcome === "pass").length;
  if (passes === outcomes.length) return "pass";
  return passes === 0 ? "not_run" : "inconclusive";
}

/**
 * When each reference was joined with another one, by its id: a passage checked against a reference that is now
 * read as part of another has to be checked again (ADR-0005). The joins are the library's identity decisions.
 */
function joinedAt(root: string): ReadonlyMap<string, string> {
  const folder = join(root, "library", "identity");
  if (!existsSync(folder)) return new Map();
  const events = readdirSync(folder).flatMap((name) => {
    if (!name.endsWith(".json")) return [];
    try {
      const event = JSON.parse(readFileSync(join(folder, name), "utf8")) as IdentityEvent;
      return validateIdentityEvent(event).length === 0 ? [event] : [];
    } catch {
      return [];
    }
  });
  return new Map(
    joinsInForce(orderedIdentityEvents(events)).map(({ from, event }) => [from, event.ts]),
  );
}

/** A read of one ledger: its claims and drafts, checks, evidence links and findings, built once. */
const latestOf = (times: readonly (string | undefined)[]): string | undefined =>
  times
    .filter((time) => time !== undefined)
    .sort()
    .at(-1);

export class ClaimBook {
  private readonly contents = new Map<
    string,
    { record: Record<string, unknown>; path: string } | undefined
  >();
  private linksByClaim:
    | ReadonlyMap<string, { id: string; record: Record<string, unknown> }[]>
    | undefined;

  private constructor(
    private readonly ledger: FileLedger,
    private readonly checks: readonly CheckRecord[],
    private readonly stamps: ReadonlyMap<string, string>,
    private readonly history: AdmittedHistory,
    private readonly retractions: ReadonlyMap<string, { by: string; reason: string; at: string }>,
    private readonly joined: ReadonlyMap<string, string>,
  ) {}

  /** The book of each record that is open: making it reads all its checks. */
  private static readonly books = new WeakMap<Promise<FileLedger>, Promise<ClaimBook>>();

  /** Opens the ledger at `root` to read only. A folder with no ledger has no claims. */
  static async open(path: string): Promise<ClaimBook | undefined> {
    const opened = readRecord(path);
    if (opened === undefined) return undefined;
    const known = ClaimBook.books.get(opened);
    if (known !== undefined) return known;
    const book = opened.then((ledger) => ClaimBook.read(ledger));
    ClaimBook.books.set(opened, book);
    book.catch(() => ClaimBook.books.delete(opened));
    return book;
  }

  private static async read(ledger: FileLedger): Promise<ClaimBook> {
    const stamps = new Map<string, string>();
    for (const event of ledger.indexedEvents())
      for (const ref of event.generated) stamps.set(`${ref.kind}:${ref.id}`, event.ts);
    const retractions = new Map<string, { by: string; reason: string; at: string }>();
    for (const event of ledger.indexedEvents())
      if (event.type === "retraction")
        for (const ref of event.used)
          retractions.set(ref.id, { by: event.agent.id, reason: event.note ?? "", at: event.ts });
    return new ClaimBook(
      ledger,
      await ledger.allChecks(),
      stamps,
      ledger.admittedHistory(),
      retractions,
      joinedAt(ledger.root),
    );
  }

  private staleClaims: Promise<ReadonlySet<string>> | undefined;
  /** The claims a retracted source sits behind. */
  private stale(): Promise<ReadonlySet<string>> {
    this.staleClaims ??= this.ledger
      .stale()
      .then(({ claims }) => new Set(claims.map((claim) => claim.id)));
    return this.staleClaims;
  }

  private damagedOnes: Promise<readonly DamagedClaim[]> | undefined;
  /** The claims whose file was changed or lost outside the application: looked for once, as it reads the whole record. */
  damaged(): Promise<readonly DamagedClaim[]> {
    this.damagedOnes ??= damagedClaims(this.ledger);
    return this.damagedOnes;
  }

  /** The text of an admitted entity as the ledger admitted it. A file that drifted is not read; of a claim, what was recorded is. */
  private content(
    kind: string,
    id: string,
  ): { record: Record<string, unknown>; path: string } | undefined {
    const key = `${kind}:${id}`;
    if (!this.contents.has(key))
      this.contents.set(key, this.readContent(this.ledger.entityByRef(kind, id)));
    return this.contents.get(key);
  }

  private readContent(
    entity: IndexedEntity | undefined,
  ): { record: Record<string, unknown>; path: string } | undefined {
    if (entity === undefined) return undefined;
    try {
      const live = join(this.ledger.root, entity.path);
      let text = existsSync(live) ? readFileSync(live, "utf8") : undefined;
      if (text === undefined || sha256Hex(text) !== entity.byteHash)
        text =
          entity.kind === "claim" ? recordedBytes(this.ledger.root, entity.byteHash) : undefined;
      if (text === undefined) return undefined;
      const record = JSON.parse(text) as unknown;
      return isPlainObject(record) ? { record, path: entity.path } : undefined;
    } catch {
      return undefined;
    }
  }

  private links(claimId: string): readonly { id: string; record: Record<string, unknown> }[] {
    if (this.linksByClaim === undefined) {
      const byClaim = new Map<string, { id: string; record: Record<string, unknown> }[]>();
      for (const entity of this.ledger.indexedEntities()) {
        if (entity.kind !== "evidence-link") continue;
        const link = this.content("evidence-link", entity.id);
        if (typeof link?.record.claimId !== "string") continue;
        const found = byClaim.get(link.record.claimId) ?? [];
        found.push({ id: entity.id, record: link.record });
        byClaim.set(link.record.claimId, found);
      }
      for (const found of byClaim.values())
        found.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      this.linksByClaim = byClaim;
    }
    return this.linksByClaim.get(claimId) ?? [];
  }

  /** What a record of the ledger is called. A reference is a record of the library, which is who names it. */
  private titleOf(kind: string, id: string): string | undefined {
    const { title, recordVersion } = this.content(kind, id)?.record ?? {};
    return typeof title === "string" && recordVersion === undefined ? title : undefined;
  }

  /** The admitted revision of an entity: what a check of it names. */
  revisionOf(kind: string, id: string): string | undefined {
    return this.ledger.entityByRef(kind, id)?.byteHash;
  }

  /** The check examined what is there now, and the reference it looked into was not joined with another since. */
  private applies(check: CheckRecord): boolean {
    if (!this.ledger.isApplicable(check)) return false;
    if (this.joined.size === 0 || check.subject.kind !== "evidence-link") return true;
    const target = this.content("evidence-link", check.subject.id)?.record.target;
    const since = isPlainObject(target) ? this.joined.get(String(target.id)) : undefined;
    return since === undefined || (this.stamp(check) ?? "") >= since;
  }

  /** The newest applicable check of a dimension on one subject. */
  private latest(subject: EntityRef, dimension: CheckDimension): CheckRecord | undefined {
    const onSubject = this.checks.filter(
      (check) =>
        check.dimension === dimension &&
        check.subject.kind === subject.kind &&
        check.subject.id === subject.id,
    );
    const applicable = onSubject.filter((check) => this.applies(check));
    return applicable.at(-1);
  }

  private states(subjects: readonly EntityRef[]): DimensionStates {
    const result = {} as Record<CheckDimension, CheckOutcome>;
    for (const dimension of ALL_CHECK_DIMENSIONS) {
      const checked = subjects.filter((subject) =>
        this.checks.some(
          (check) =>
            check.dimension === dimension &&
            check.subject.kind === subject.kind &&
            check.subject.id === subject.id,
        ),
      );
      result[dimension] = combine(
        checked.map((subject) => this.latest(subject, dimension)?.outcome ?? "not_run"),
      );
    }
    return result;
  }

  private stamp(check: CheckRecord): string | undefined {
    return this.stamps.get(`check:${check.id}`);
  }

  private async findings(claimId: string, revisions: readonly string[]): Promise<FindingLine[]> {
    // A finding is a failing check: a claim with none has no lifecycle to derive.
    const failing = this.checks.some(
      (check) =>
        check.outcome === "fail" && check.subject.kind === "claim" && check.subject.id === claimId,
    );
    if (!failing) return [];
    const statuses = await this.ledger.findings(
      { kind: "claim", id: claimId },
      undefined,
      this.history,
    );
    return statuses.flatMap((status) => {
      const check = this.checks.find((candidate) => candidate.id === status.findingCheckId);
      if (check === undefined) return [];
      const confirming = this.checks.find((candidate) => candidate.id === status.confirmingCheckId);
      const number = (hash: string | undefined): number | undefined => {
        const index = hash === undefined ? -1 : revisions.indexOf(hash);
        return index < 0 ? undefined : index + 1;
      };
      const raisedOn = number(status.failingRevision);
      const confirmedOn = number(confirming?.subject.revision);
      return [
        {
          id: status.findingCheckId,
          dimension: status.dimension,
          by: check.performedBy.id,
          byAgent: check.performedBy.model !== undefined,
          reason: check.reason,
          status: status.status,
          ...(this.stamp(check) === undefined ? {} : { at: this.stamp(check) as string }),
          ...(raisedOn === undefined ? {} : { raisedOn }),
          ...(confirmedOn === undefined ? {} : { confirmedOn }),
        },
      ];
    });
  }

  private drafts(): { id: string; draft: Record<string, unknown>; file: string }[] {
    const dir = join(this.ledger.root, "claims", "draft");
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .flatMap((name) => {
        try {
          const draft = JSON.parse(readFileSync(join(dir, name), "utf8")) as unknown;
          const claim =
            isPlainObject(draft) && isPlainObject(draft.claim) ? draft.claim : undefined;
          return draft !== null &&
            isPlainObject(draft) &&
            typeof claim?.id === "string" &&
            typeof claim.text === "string"
            ? [{ id: claim.id, draft, file: join(dir, name) }]
            : [];
        } catch {
          return [];
        }
      });
  }

  private async row(id: string): Promise<ClaimRow | undefined> {
    const claim = this.content("claim", id);
    if (claim === undefined) return undefined;
    const links = this.links(id);
    const subjects: EntityRef[] = [
      { kind: "claim", id },
      ...links.map((link) => ({ kind: "evidence-link" as const, id: link.id })),
    ];
    const subjectKeys = new Set(subjects.map((subject) => `${subject.kind}:${subject.id}`));
    const onClaim = this.checks.filter((check) =>
      subjectKeys.has(`${check.subject.kind}:${check.subject.id}`),
    );
    const newest = [...onClaim]
      .filter((check) => this.stamp(check) !== undefined)
      .sort((a, b) => (this.stamp(a) as string).localeCompare(this.stamp(b) as string))
      .at(-1);
    const revisions = this.ledger.revisionsOf(claim.path, this.history);
    const findings = await this.findings(id, revisions);
    const scope = typeof claim.record.scope === "string" ? claim.record.scope : undefined;
    return {
      id,
      text: String(claim.record.text ?? ""),
      ...(scope === undefined ? {} : { scope }),
      status: "promoted",
      revision: Math.max(1, revisions.length),
      states: this.states(subjects),
      retracted: (await this.stale()).has(id),
      estimated: links.some((link) => this.isEstimate(link.record.target)),
      supporting: links.filter((link) => link.record.relation === "supports").length,
      refuting: links.filter((link) => link.record.relation === "refutes").length,
      ...(newest === undefined
        ? {}
        : {
            last: {
              dimension: newest.dimension,
              by: newest.performedBy.id,
              at: this.stamp(newest) as string,
            },
          }),
      findings: this.waiting(id, findings),
    };
  }

  private waiting(id: string, findings: readonly FindingLine[]): ClaimRow["findings"] {
    const said = [...findings, ...commentsOf(this.ledger.root, id)];
    return { open: said.filter(({ status }) => status === "open").length, total: said.length };
  }

  /** The target of a link was retracted, or was made from something that was. */
  private hasFallen(target: unknown): boolean {
    return this.fellAt(target) !== undefined;
  }
  private fellAt(target: unknown): string | undefined {
    if (!isPlainObject(target)) return undefined;
    const behind =
      target.kind !== "artifact"
        ? [String(target.id)]
        : this.ledger
            .indexedEvents()
            .filter(
              (event) =>
                event.type !== "retraction" &&
                event.generated.some(({ kind, id }) => kind === "artifact" && id === target.id),
            )
            .flatMap(({ used }) => used.map(({ id }) => id));
    return latestOf(behind.map((id) => this.retractions.get(id)?.at));
  }

  /** What happened under each accepted claim. A claim whose basis is as it was says only what files it rests on. */
  changesOfClaims(): readonly ClaimSince[] {
    return this.ledger
      .indexedEntities()
      .filter(({ kind }) => kind === "claim")
      .map(({ id }) => {
        const links = this.links(id);
        const subjects = new Set([id, ...links.map((link) => link.id)]);
        const looked = latestOf(
          this.checks
            .filter(
              ({ subject, performedBy }) =>
                subjects.has(subject.id) &&
                performedBy.model === undefined &&
                performedBy.exposure !== "mechanical",
            )
            .map((check) => this.stamp(check)),
        );
        const retractedAt = latestOf(links.map(({ record }) => this.fellAt(record.target)));
        const lostAt = latestOf(
          links.map((link) => {
            const check = this.latest({ kind: "evidence-link", id: link.id }, "locator-validity");
            return check?.outcome === "fail" ? this.stamp(check) : undefined;
          }),
        );
        return {
          id,
          ...(looked === undefined ? {} : { looked }),
          ...(retractedAt === undefined ? {} : { retractedAt }),
          ...(lostAt === undefined ? {} : { lostAt }),
          files: links.flatMap(({ record: { target } }) => {
            const file =
              isPlainObject(target) && target.kind === "artifact"
                ? this.resultOf(String(target.id)).file
                : undefined;
            return file === undefined ? [] : [file];
          }),
          proofs: links.flatMap(({ record: { target } }) => {
            if (!isPlainObject(target) || target.kind !== "artifact") return [];
            const { file, proof } = this.resultOf(String(target.id));
            const name = this.titleOf("artifact", String(target.id));
            return file === undefined || proof === undefined || name === undefined
              ? []
              : [{ file, name, meaning: proof.meaning }];
          }),
        };
      });
  }

  private isEstimate(target: unknown): boolean {
    return (
      isPlainObject(target) &&
      target.kind === "artifact" &&
      this.content("artifact", String(target.id))?.record.estimate === true
    );
  }

  /** The evidence of a draft whose links can be read. */
  private evidenceOf(
    draft: Record<string, unknown>,
  ): readonly Pick<DraftEvidence, "evidence" | "locatorCheck" | "compared">[] {
    return [draft, ...(Array.isArray(draft.also) ? draft.also : [])].filter(
      (one): one is Pick<DraftEvidence, "evidence" | "locatorCheck" | "compared"> =>
        isPlainObject(one) && isPlainObject(one.evidence) && typeof one.evidence.id === "string",
    );
  }

  private draftRow(entry: { id: string; draft: Record<string, unknown>; file: string }): ClaimRow {
    const claim = entry.draft.claim as Record<string, unknown>;
    const evidence = this.evidenceOf(entry.draft);
    const looked = evidence.flatMap(({ locatorCheck }) =>
      typeof locatorCheck?.performedBy?.id === "string" ? [locatorCheck.performedBy.id] : [],
    );
    // A draft with a person's name is theirs, whatever looked for its passages.
    const drafter = typeof entry.draft.author === "string" ? undefined : looked[0];
    const last = looked.at(-1);
    const passage = combine(
      evidence.map(
        ({ locatorCheck }) =>
          OUTCOMES.find((candidate) => candidate === locatorCheck?.outcome) ?? "not_run",
      ),
    );
    const states = Object.fromEntries(
      ALL_CHECK_DIMENSIONS.map((dimension) => [
        dimension,
        dimension === "locator-validity" ? passage : "not_run",
      ]),
    ) as DimensionStates;
    const count = (relation: string) =>
      evidence.filter(({ evidence: link }) => link.relation === relation).length;
    return {
      id: entry.id,
      text: String(claim.text),
      ...(typeof claim.scope === "string" ? { scope: claim.scope } : {}),
      status: "draft",
      ...(drafter === undefined ? {} : { drafter }),
      revision: 1,
      states,
      retracted: evidence.some(({ evidence: link }) => this.hasFallen(link.target)),
      estimated: evidence.some(({ evidence: link }) => this.isEstimate(link.target)),
      supporting: count("supports"),
      refuting: count("refutes"),
      // The checks are kept with the draft, in the same file: that is when the last was made.
      ...(last === undefined
        ? {}
        : {
            last: {
              dimension: "locator-validity" as const,
              by: last,
              at: statSync(entry.file).mtime.toISOString(),
            },
          }),
      findings: this.waiting(entry.id, []),
    };
  }

  /** Every claim, promoted ones first by id and then the drafts by id; at most MAX_CLAIMS, and `truncated` says when more were left out. */
  async claims(): Promise<{ rows: ClaimRow[]; truncated: boolean }> {
    const rows: ClaimRow[] = [];
    const ids = this.ledger
      .indexedEntities()
      .filter((entity) => entity.kind === "claim")
      .map((entity) => entity.id)
      .sort();
    const drafts = this.drafts();
    let truncated = false;
    for (const id of ids) {
      if (rows.length >= MAX_CLAIMS) {
        truncated = true;
        break;
      }
      const row = await this.row(id);
      if (row !== undefined) rows.push(row);
    }
    for (const entry of drafts) {
      if (rows.some((row) => row.id === entry.id)) continue;
      if (rows.length >= MAX_CLAIMS) {
        truncated = true;
        break;
      }
      rows.push(this.draftRow(entry));
    }
    return { rows, truncated };
  }

  /** The admitted claims that rest on each source, by source id: an evidence link of the claim points at the source. */
  claimsBySource(): ReadonlyMap<string, readonly string[]> {
    const bySource = new Map<string, Set<string>>();
    for (const entity of this.ledger.indexedEntities()) {
      if (entity.kind !== "evidence-link") continue;
      const link = this.content("evidence-link", entity.id)?.record;
      const target = link?.target;
      if (typeof link?.claimId !== "string" || !isPlainObject(target)) continue;
      if (target.kind !== "source" || typeof target.id !== "string") continue;
      bySource.set(target.id, (bySource.get(target.id) ?? new Set()).add(link.claimId));
    }
    return new Map([...bySource].map(([source, claims]) => [source, [...claims].sort()]));
  }

  /** Every entity of the ledger by kind. */
  kinds(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const entity of this.ledger.indexedEntities())
      counts[entity.kind] = (counts[entity.kind] ?? 0) + 1;
    return counts;
  }

  /** One claim with its evidence, its checks (current and stale) and its findings. */
  async claim(id: string): Promise<ClaimDetail | undefined> {
    const row = (await this.row(id)) ?? (await this.draft(id));
    if (row === undefined) return undefined;
    if (row.status === "draft") {
      const entry = this.drafts().find((candidate) => candidate.id === id) as {
        draft: Record<string, unknown>;
        file: string;
      };
      const evidence = this.evidenceOf(entry.draft);
      const claim = entry.draft.claim as Record<string, unknown>;
      return {
        ...row,
        questionIds: Array.isArray(claim.questionIds)
          ? claim.questionIds.filter((q): q is string => typeof q === "string")
          : [],
        evidence: evidence.map(({ evidence: link, locatorCheck, compared }) =>
          this.evidenceLine(
            link.id,
            { ...link },
            locatorCheck,
            compared?.words === wordsHash(claim) ? compared : undefined,
          ),
        ),
        checks: evidence.flatMap(({ locatorCheck }) =>
          locatorCheck === undefined ? [] : [this.checkLine(locatorCheck, true)],
        ),
        findingList: [],
        comments: commentsOf(this.ledger.root, id),
        searches: searchesOf(this.ledger.root, id),
        ...falseIf(claim),
        versions: [],
        stagedAt: statSync(entry.file).mtime.toISOString(),
      };
    }
    const claim = this.content("claim", id) as { record: Record<string, unknown>; path: string };
    const links = this.links(id);
    const subjectKeys = new Set([
      `claim:${id}`,
      ...links.map((link) => `evidence-link:${link.id}`),
    ]);
    const revisions = this.ledger.revisionsOf(claim.path, this.history);
    const lines = this.checks
      .filter((check) => subjectKeys.has(`${check.subject.kind}:${check.subject.id}`))
      .map((check) => this.checkLine(check, this.applies(check), revisions))
      .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
    return {
      ...row,
      questionIds: Array.isArray(claim.record.questionIds)
        ? claim.record.questionIds.filter((q): q is string => typeof q === "string")
        : [],
      evidence: links.map((link) =>
        this.evidenceLine(
          link.id,
          link.record,
          this.latest({ kind: "evidence-link", id: link.id }, "locator-validity"),
          this.comparedOf(link.id),
        ),
      ),
      checks: lines,
      findingList: await this.findings(id, revisions),
      comments: commentsOf(this.ledger.root, id),
      searches: searchesOf(this.ledger.root, id),
      ...falseIf(claim.record),
      versions: this.versionsOf(claim.path),
    };
  }

  private versionsOf(path: string): ClaimVersion[] {
    return this.history.accepted
      .filter(({ record }) =>
        record.transaction.changes.some(
          (change) => change.path === path && change.operation !== "delete",
        ),
      )
      .map(({ record }, at) => ({
        revision: at + 1,
        by: record.transaction.author.id,
        at: record.transaction.ts,
      }));
  }

  /** The records of one kind with the claims that rest on them. */
  basis(kind: "source" | "run" | "artifact"): ClaimBasis[] {
    const claims = new Map<string, Set<string>>();
    // A draft rests on its evidence too: when the source falls, the person should not accept it.
    const links = [
      ...this.ledger
        .indexedEntities()
        .filter((entity) => entity.kind === "evidence-link")
        .map(({ id }) => id)
        .sort()
        .map((id) => this.content("evidence-link", id)?.record),
      ...this.draftLinks(),
    ];
    for (const link of links) {
      const target = link?.target;
      if (typeof link?.claimId !== "string" || !isPlainObject(target) || target.kind !== kind)
        continue;
      const id = String(target.id);
      claims.set(id, (claims.get(id) ?? new Set()).add(link.claimId));
    }
    const events = kind === "artifact" ? this.ledger.indexedEvents() : [];
    return [...claims]
      .map(([id, on]): ClaimBasis => {
        const title = this.titleOf(kind, id);
        const retracted = kind === "source" ? this.retractions.get(id) : undefined;
        const repeated =
          kind === "run" ? this.latest({ kind, id }, "execution-reproduction")?.outcome : undefined;
        const madeBy = events
          .find((event) => event.generated.some((ref) => ref.kind === kind && ref.id === id))
          ?.used.find((ref) => ref.kind === "run")?.id;
        const run =
          madeBy === undefined
            ? kind === "artifact"
              ? this.resultOf(id).from
              : undefined
            : (this.titleOf("run", madeBy) ?? madeBy);
        return {
          id,
          name: title ?? id,
          claims: [...on].sort(),
          ...(retracted === undefined ? {} : { retracted }),
          ...(repeated === undefined ? {} : { repeated }),
          ...(run === undefined ? {} : { madeBy: run }),
        };
      })
      .sort((a, b) => (a.claims[0] as string).localeCompare(b.claims[0] as string));
  }

  private draftLinks(): Record<string, unknown>[] {
    return this.drafts().flatMap(({ draft }) =>
      this.evidenceOf(draft).map(({ evidence }) => ({ ...evidence })),
    );
  }

  /** The claims, drafts too, that have evidence made from each note, by the id of the note. */
  claimsByNote(): ReadonlyMap<string, readonly { readonly id: string; readonly text: string }[]> {
    const drafts = this.drafts();
    const textOf = (id: string): string => {
      const claim =
        this.content("claim", id)?.record ?? drafts.find((entry) => entry.id === id)?.draft.claim;
      return isPlainObject(claim) && typeof claim.text === "string" ? claim.text : id;
    };
    const links = [
      ...this.ledger
        .indexedEntities()
        .filter(({ kind }) => kind === "evidence-link")
        .map(({ id }) => this.content("evidence-link", id)?.record),
      ...this.draftLinks(),
    ];
    const byNote = new Map<string, Set<string>>();
    for (const link of links)
      if (typeof link?.note === "string" && typeof link.claimId === "string")
        byNote.set(link.note, (byNote.get(link.note) ?? new Set()).add(link.claimId));
    return new Map(
      [...byNote].map(([note, ids]) => [
        note,
        [...ids].sort().map((id) => ({ id, text: textOf(id) })),
      ]),
    );
  }

  private async draft(id: string): Promise<ClaimRow | undefined> {
    const entry = this.drafts().find((candidate) => candidate.id === id);
    return entry === undefined ? undefined : this.draftRow(entry);
  }

  private checkLine(
    check: CheckRecord,
    current: boolean,
    revisions: readonly string[] = [],
  ): CheckLine {
    const at = this.stamp(check);
    const revision =
      check.subject.kind === "claim" ? revisions.indexOf(check.subject.revision) + 1 : 0;
    return {
      id: check.id,
      dimension: check.dimension,
      subject: { kind: check.subject.kind, id: check.subject.id },
      outcome: check.outcome,
      reason: check.reason,
      limitations: check.limitations,
      procedure: `${check.procedure.id} ${check.procedure.version}`,
      by: check.performedBy.id,
      byAgent: check.performedBy.model !== undefined,
      exposure: check.performedBy.exposure,
      current,
      ...(revision === 0 ? {} : { revision }),
      ...(at === undefined ? {} : { at }),
    };
  }

  /** What the ledger recorded of a result when it was put under a claim. */
  private resultOf(
    id: string,
  ): Pick<EvidenceLine["target"], "file" | "from" | "estimate" | "proof"> {
    const { file, from, estimate, type, states, terms, byteHash } =
      this.content("artifact", id)?.record ?? {};
    return {
      ...(type === "proof" && typeof byteHash === "string"
        ? {
            proof: {
              states: String(states ?? ""),
              terms: Array.isArray(terms) ? terms.map(String) : [],
              meaning: byteHash,
            },
          }
        : {}),
      ...(typeof file === "string" ? { file } : {}),
      ...(typeof from === "string" ? { from } : {}),
      ...(estimate === true ? { estimate } : {}),
    };
  }

  private comparedOf(link: string): EvidenceLine["compared"] {
    const check = this.latest({ kind: "evidence-link", id: link }, "semantic-support");
    if (check?.procedure.id !== COMPARED.id) return undefined;
    if (check.outcome !== "pass" && check.outcome !== "fail") return undefined;
    const at = this.stamp(check);
    return {
      outcome: check.outcome,
      reason: check.reason,
      by: check.performedBy.id,
      ...(at === undefined ? {} : { at }),
    };
  }

  private evidenceLine(
    id: string,
    link: Record<string, unknown>,
    validity: CheckRecord | undefined,
    compared: EvidenceLine["compared"],
  ): EvidenceLine {
    const target = isPlainObject(link.target) ? link.target : {};
    const kind = String(target.kind ?? "");
    const targetId = String(target.id ?? "");
    const title = this.titleOf(kind, targetId);
    const locator = isPlainObject(link.locator) ? link.locator : {};
    const selectors = Array.isArray(locator.selectors)
      ? locator.selectors.filter(isPlainObject)
      : [];
    const fragment = selectors.find(
      (s) => s.type === "FragmentSelector" && typeof s.value === "string",
    );
    const page =
      typeof fragment?.value === "string"
        ? /(?:^|&)page=(\d+)/.exec(fragment.value)?.[1]
        : undefined;
    const quote = selectors.find(
      (s) => s.type === "TextQuoteSelector" && typeof s.exact === "string",
    );
    return {
      id,
      relation: String(link.relation ?? ""),
      target: {
        kind: kind as EntityRef["kind"],
        id: targetId,
        ...(this.hasFallen(target) ? { retracted: true as const } : {}),
        ...(kind === "artifact" ? this.resultOf(targetId) : {}),
        ...(title === undefined ? {} : { title }),
      },
      ...(page === undefined ? {} : { page }),
      ...(typeof quote?.exact === "string" ? { quote: quote.exact } : {}),
      ...(compared === undefined
        ? {}
        : {
            compared: {
              outcome: compared.outcome,
              reason: compared.reason,
              by: compared.by,
              ...(compared.at === undefined ? {} : { at: compared.at }),
            },
          }),
      validity: {
        outcome: validity?.outcome ?? "not_run",
        ...(validity === undefined ? {} : { reason: validity.reason }),
      },
    };
  }
}

/** The counts a Ledger page draws beside its table, from the claims it lists and the ledger's entities. */
export function countClaims(
  rows: readonly ClaimRow[],
  kinds: Readonly<Record<string, number>>,
): ClaimCounts {
  const byDimension = Object.fromEntries(
    ALL_CHECK_DIMENSIONS.map((dimension) => [
      dimension,
      Object.fromEntries(
        OUTCOMES.map((outcome) => [
          outcome,
          rows.filter((row) => row.states[dimension] === outcome).length,
        ]),
      ),
    ]),
  ) as unknown as ClaimCounts["byDimension"];
  return {
    claims: rows.length,
    byStatus: {
      promoted: rows.filter((row) => row.status === "promoted").length,
      draft: rows.filter((row) => row.status === "draft").length,
    },
    byDimension,
    withOpenFindings: rows.filter((row) => row.findings.open > 0).length,
    openFindings: rows.reduce((sum, row) => sum + row.findings.open, 0),
    refutedOrInconclusive: rows.filter((row) =>
      ALL_CHECK_DIMENSIONS.some(
        (d) => row.states[d] === "fail" || row.states[d] === "inconclusive",
      ),
    ).length,
    byKind: kinds,
  };
}
