/**
 * Open problems (ADR-0017): what a source says is not known, in its words, and what later sources did about it. No status
 * is stored: a problem is not "open" or "solved" here, it has links, and a view says how many of each there are.
 *
 * Two problems that are one are merged by marking one of them (`mergedInto`): its record and its links stay as they were,
 * and are read with the other's. Taking the mark away separates them.
 *
 * What the agent finds waits in `problems/proposed/`, one file per problem, outside the record: a new problem with its links,
 * or more links of a problem that is in the record. A person keeps it, and then it enters with their name.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckOutcome, CheckRecord, EntityRef, Locator } from "@kinquiria/core";
import { type CheckableLink, openLedger, recordedBytes } from "./claim-writes.js";
import { bytesOf, type ClaimActor, commitRecords, type RecordChange } from "./commit-records.js";
import { FileLedger, sha256Hex } from "./engine.js";
import { readRecord } from "./read-record.js";
import { ClaimRefusal } from "./refusal.js";

/** What a source does about a problem. A problem that a solution opens (`opens`) is not recorded yet. */
export const PROBLEM_RELATIONS = [
  "poses",
  "resolves",
  "disputes",
  "addresses",
  "reaffirms",
] as const;
export type ProblemRelation = (typeof PROBLEM_RELATIONS)[number];

export interface ProblemWords {
  readonly text: string;
  /** Required: a later work solves the problem only if it holds under these conditions (ADR-0001 amendment). */
  readonly scope: string;
  /** The ids of the themes of the project it belongs to. */
  readonly themes?: readonly string[] | undefined;
}
/** What a source says, as it is picked: where it is and what it does about the problem. */
export interface NewProblemLink {
  readonly relation: ProblemRelation;
  readonly target: EntityRef;
  readonly locator: Locator;
  /** The note a person made it from. */
  readonly note?: string;
}
export interface ProblemLink extends NewProblemLink {
  readonly id: string;
  /** What looking for the passage found. */
  readonly found: CheckOutcome;
  readonly proposed: boolean;
  /** The source was marked as retracted. */
  readonly retracted: boolean;
  /** Whether its words do what the relation says, by a reader that saw the page and not who proposed it (decision 5). */
  readonly reading?: LinkReading;
}
export interface LinkReading {
  readonly outcome: CheckOutcome;
  readonly reason: string;
}
export interface Problem extends ProblemWords {
  readonly id: string;
  /** The agent found it and nobody has kept it yet. */
  readonly proposed: boolean;
  readonly links: readonly ProblemLink[];
  /** The problems that a person said are this one: their works are among its links. */
  readonly merged: readonly (ProblemWords & { readonly id: string })[];
  /** The problems that the agent says are this one, and why. */
  readonly same: readonly SameProblem[];
}
export interface SameProblem {
  readonly id: string;
  readonly why: string;
}

interface ProposedLink {
  readonly link: NewProblemLink & { readonly id: string };
  readonly check: CheckRecord;
  readonly reading?: CheckRecord;
}
interface Proposal {
  readonly proposalVersion: 1;
  readonly id: string;
  readonly author: string;
  readonly at: string;
  /** Absent when it only adds links to a problem of the record. */
  readonly problem?: ProblemWords;
  readonly links: readonly ProposedLink[];
  /** The problems it is said to be the same as. */
  readonly same?: readonly SameProblem[];
}
type Look = (link: CheckableLink) => Promise<CheckRecord>;
/** What the second reader is given: the problem, what the work is said to do, and the solutions it may dispute. */
export interface LinkToRead extends Omit<CheckableLink, "link"> {
  readonly link: NewProblemLink;
  readonly problem: ProblemWords;
  readonly solutions: readonly NewProblemLink[];
}
/** `undefined` when no reader could answer: the proposal waits without a second reading. */
type ReadAgain = (asked: LinkToRead) => Promise<CheckRecord | undefined>;
/** What a source is said to have achieved, and so what can be claimed for it in error. */
const READ_AGAIN: readonly ProblemRelation[] = ["resolves", "disputes"];

const PAGE = "problems-page";
export const MAX_PROBLEM_TEXT = 2000;
const PROPOSED = "problems/proposed";
/** A proposal waits for a person: it is no record that somebody wrote by hand. */
export const isProposalFile = (path: string): boolean =>
  /^problems\/proposed\/P-\d+\.json$/.test(path);

const checkId = (id: string): void => {
  if (!/^P-\d+$/.test(id)) throw new ClaimRefusal("No problem {id}.", { id });
};
const proposalFile = (root: string, id: string): string => {
  checkId(id);
  return join(root, PROPOSED, `${id}.json`);
};
function readProposal(root: string, id: string): Proposal | undefined {
  const file = proposalFile(root, id);
  if (!existsSync(file)) return undefined;
  try {
    const read = JSON.parse(readFileSync(file, "utf8")) as Omit<Proposal, "same"> & {
      // One only, as the first versions kept it.
      readonly same?: SameProblem | readonly SameProblem[];
    };
    const { same, ...rest } = read;
    return read.proposalVersion === 1 && read.id === id && Array.isArray(read.links)
      ? { ...rest, ...(same === undefined ? {} : { same: [same].flat() as SameProblem[] }) }
      : undefined;
  } catch {
    return undefined;
  }
}
function storeProposal(root: string, proposal: Proposal): void {
  const file = proposalFile(root, proposal.id);
  if (
    proposal.problem === undefined &&
    proposal.links.length === 0 &&
    (proposal.same ?? []).length === 0
  ) {
    rmSync(file, { force: true });
    return;
  }
  // The library's ledger, if this is the first thing it keeps.
  new FileLedger(root);
  mkdirSync(join(root, PROPOSED), { recursive: true });
  writeFileSync(file, bytesOf(proposal));
}
const proposals = (root: string): Proposal[] => {
  const folder = join(root, PROPOSED);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).flatMap((name) => {
    if (!isProposalFile(`${PROPOSED}/${name}`)) return [];
    return readProposal(root, name.replace(/\.json$/, "")) ?? [];
  });
};

const trimmed = ({ text, scope, themes = [] }: ProblemWords): ProblemWords => {
  const words = { text: text.trim(), scope: scope.trim() };
  if (words.text === "")
    throw new ClaimRefusal("A problem needs a sentence that says what is not known.");
  if (words.scope === "")
    throw new ClaimRefusal("A problem needs what it applies to: a solution is judged under it.");
  if (words.text.length > MAX_PROBLEM_TEXT || words.scope.length > MAX_PROBLEM_TEXT)
    throw new ClaimRefusal("A problem has at most {most} characters.", { most: MAX_PROBLEM_TEXT });
  return { ...words, ...(themes.length === 0 ? {} : { themes: [...new Set(themes)] }) };
};
/** The words of a problem and what it applies to, the same for two that differ in nothing else than capitals and spaces. */
const asSaid = ({ text, scope }: ProblemWords): string =>
  [text, scope].map((one) => one.trim().replace(/\s+/g, " ").toLowerCase()).join("\n");
const place = ({ target, locator }: Pick<NewProblemLink, "target" | "locator">) =>
  JSON.stringify([target.kind, target.id, locator.assetId, locator.selectors]);

interface Kept {
  readonly record: Record<string, unknown> & { readonly id: string };
  readonly byteHash: string;
}
/** The records of a kind as they were admitted: a file that was changed by hand is read as it was. */
const recordsOf = (ledger: FileLedger, kind: "problem" | "problem-link"): Kept[] =>
  ledger.indexedEntities().flatMap((entity) => {
    if (entity.kind !== kind) return [];
    const bytes = recordedBytes(ledger.root, entity.byteHash);
    return bytes === undefined
      ? []
      : [{ record: JSON.parse(bytes) as Kept["record"], byteHash: entity.byteHash }];
  });
const mergedInto = ({ record }: Kept): string | undefined =>
  (record.mergedInto as { readonly id: string } | undefined)?.id;
const inForce = (kept: Kept): boolean =>
  kept.record.withdrawn === undefined && mergedInto(kept) === undefined;
/** The problems that are read with one: those merged into it, and those merged into them before. */
const mergedWith = (all: readonly Kept[], id: string): readonly Kept[] =>
  all
    .filter((one) => one.record.withdrawn === undefined && mergedInto(one) === id)
    .flatMap((one) => [one, ...mergedWith(all, one.record.id)]);
/** The same words of the same work, said to do the same: two problems that are one can both have them. */
const once = (links: readonly ProblemLink[]): ProblemLink[] =>
  [
    ...new Map(links.toReversed().map((one) => [one.relation + place(one), one])).values(),
  ].toReversed();

const readingOf = ({ outcome, reason }: CheckRecord): LinkReading => ({ outcome, reason });

/** The problems of a library, by number. Reading creates and writes nothing. */
export async function readProblems(root: string): Promise<readonly Problem[]> {
  const waiting = proposals(root);
  const ledger = await readRecord(root);
  // A reference that was withdrawn: what it said stays, and says so.
  const retracted = new Set(
    (ledger?.indexedEvents() ?? []).flatMap((event) =>
      event.type === "retraction" ? event.used.map(({ id }) => id) : [],
    ),
  );
  const found = new Map<string, CheckOutcome>();
  const readings = new Map<string, LinkReading>();
  for (const { kind, id, byteHash } of ledger?.indexedEntities() ?? []) {
    if (kind !== "check") continue;
    const bytes = recordedBytes(root, byteHash);
    const check = bytes === undefined ? undefined : (JSON.parse(bytes) as CheckRecord);
    if (check?.subject?.kind !== "problem-link" || id === undefined) continue;
    if (check.dimension === "semantic-support") readings.set(check.subject.id, readingOf(check));
    else found.set(check.subject.id, check.outcome);
  }
  const links = ledger === undefined ? [] : recordsOf(ledger, "problem-link");
  const all = ledger === undefined ? [] : recordsOf(ledger, "problem");
  const kept = all.filter(inForce);
  const listed = new Set(kept.map(({ record }) => record.id));
  /** Said of one of them, it is said of both; of one that is not in the list any more, of none. */
  const sameAs = (id: string): SameProblem[] =>
    waiting.flatMap(({ id: one, same = [] }) =>
      same.flatMap((said) =>
        !listed.has(one) || !listed.has(said.id)
          ? []
          : one === id
            ? [said]
            : said.id === id
              ? [{ id: one, why: said.why }]
              : [],
      ),
    );
  const linkOf = ({ link, check, reading }: ProposedLink): ProblemLink => ({
    ...link,
    ...(reading === undefined ? {} : { reading: readingOf(reading) }),
    found: check.outcome,
    proposed: true,
    retracted: retracted.has(link.target.id),
  });
  const words = ({ text, scope, themes }: ProblemWords): ProblemWords => ({
    text,
    scope,
    ...(themes === undefined ? {} : { themes }),
  });
  const problems: Problem[] = kept.map(({ record }) => {
    const merged = mergedWith(all, record.id).map((one) => one.record);
    const ids = new Set([record.id, ...merged.map(({ id }) => id)]);
    return {
      id: record.id,
      ...words(record as unknown as ProblemWords),
      proposed: false,
      merged: merged.map((one) => ({ id: one.id, ...words(one as unknown as ProblemWords) })),
      same: sameAs(record.id),
      links: once([
        ...links
          .filter((one) => ids.has(one.record.problemId as string))
          .map((one): ProblemLink => {
            const { relation, target, locator, note, id } =
              one.record as unknown as NewProblemLink & {
                id: string;
              };
            const reading = readings.get(id);
            return {
              ...(reading === undefined ? {} : { reading }),
              id,
              relation,
              target,
              locator,
              ...(note === undefined ? {} : { note }),
              found: found.get(id) ?? "not_run",
              proposed: false,
              retracted: retracted.has(target.id),
            };
          }),
        ...waiting
          .filter(({ id, problem }) => ids.has(id) && problem === undefined)
          .flatMap((one) => one.links.map(linkOf)),
      ]),
    };
  });
  const taken = new Set(all.map((one) => one.record.id));
  for (const { id, problem, links: own } of waiting)
    if (problem !== undefined && !taken.has(id))
      problems.push({
        id,
        ...words(problem),
        proposed: true,
        merged: [],
        same: [],
        links: own.map(linkOf),
      });
  return problems.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
}

/** Every id a library has used, so that no problem takes the number of one that was removed. */
export async function problemIds(root: string): Promise<readonly string[]> {
  const ledger = await readRecord(root);
  const kept = ledger === undefined ? [] : recordsOf(ledger, "problem");
  return [...kept.map(({ record }) => record.id), ...proposals(root).map(({ id }) => id)];
}
export function nextProblemId(taken: Iterable<string>): string {
  let last = 0;
  for (const id of taken) last = Math.max(last, Number(/^P-(\d+)$/.exec(id)?.[1] ?? 0));
  return `P-${String(last + 1).padStart(3, "0")}`;
}

/** Looks for each passage in its source, and gives the links with what was found. */
async function lookedFor(
  ledger: FileLedger,
  problemId: string,
  links: readonly NewProblemLink[],
  held: readonly Pick<NewProblemLink, "target" | "locator">[],
  look: Look,
): Promise<ProposedLink[]> {
  const taken = new Set(held.map(place));
  const looked: ProposedLink[] = [];
  for (const { relation, target, locator, note } of links) {
    if (!PROBLEM_RELATIONS.includes(relation))
      throw new ClaimRefusal("A work cannot say that of a problem.");
    const revision = ledger.entityByRef(target.kind, target.id)?.byteHash;
    if (revision === undefined)
      throw new ClaimRefusal("The library has no reference {id}.", { id: target.id });
    const link = {
      id: `L-${randomUUID()}`,
      relation,
      target,
      locator,
      ...(note === undefined ? {} : { note }),
    };
    if (taken.has(place(link)))
      throw new ClaimRefusal("That passage is already in {problem}.", { problem: problemId });
    taken.add(place(link));
    const check = await look({
      link,
      subject: {
        kind: "problem-link",
        id: link.id,
        revision: sha256Hex(bytesOf(linkRecord(problemId, link))),
      },
      inputs: [{ ...target, revision }],
    });
    looked.push({ link, check });
  }
  return looked;
}
const linkRecord = (problemId: string, link: ProposedLink["link"]) => ({
  schemaVersion: 1,
  kind: "problem-link",
  ...link,
  problemId,
});

/** Only a passage that was found in its source enters the record. */
function linkChanges(problemId: string, links: readonly ProposedLink[]): RecordChange[] {
  const missing = links.find(({ check }) => check.outcome !== "pass");
  if (missing !== undefined)
    throw new ClaimRefusal("Only passages that were found in their source are kept: {reason}", {
      reason: missing.check.reason,
    });
  return links.flatMap(({ link, check, reading }): RecordChange[] => [
    { kind: "problem-link", record: linkRecord(problemId, link) },
    ...[check, ...(reading === undefined ? [] : [reading])].map(
      (one): RecordChange => ({
        kind: "check",
        record: { schemaVersion: 1, kind: "check", ...one },
      }),
    ),
  ]);
}
const usedBy = (links: readonly ProposedLink[]): EntityRef[] => [
  ...new Map(links.map(({ link }) => [place(link), link.target] as const)).values(),
];

async function admit(
  ledger: FileLedger,
  id: string,
  words: ProblemWords,
  links: readonly ProposedLink[],
  by: ClaimActor,
): Promise<void> {
  if (!links.some(({ link }) => link.relation === "poses"))
    throw new ClaimRefusal("A problem needs the words of a work that says it is not known.");
  await commitRecords(
    ledger,
    by,
    { kind: "synthesis", instrument: PAGE },
    [
      { kind: "problem", record: { schemaVersion: 1, kind: "problem", id, ...trimmed(words) } },
      ...linkChanges(id, links),
    ],
    usedBy(links),
  );
}

/** A person writes a problem: it enters the record with the passages that state it, or not at all. */
export async function writeProblem(
  root: string,
  id: string,
  words: ProblemWords,
  links: readonly NewProblemLink[],
  look: Look,
  by: ClaimActor,
): Promise<void> {
  checkId(id);
  const next = trimmed(words);
  const ledger = await openLedger(root);
  await admit(ledger, id, next, await lookedFor(ledger, id, links, [], look), by);
}

const current = (ledger: FileLedger, id: string): Kept | undefined => {
  checkId(id);
  return recordsOf(ledger, "problem").find((one) => one.record.id === id && inForce(one));
};
const needed = (ledger: FileLedger, id: string): Kept => {
  const kept = current(ledger, id);
  if (kept === undefined) throw new ClaimRefusal("No problem {id}.", { id });
  return kept;
};

/** The person changes the sentence, what it applies to or its themes: of a proposal in place, of a problem as its next version. */
export async function reviseProblem(
  root: string,
  id: string,
  words: ProblemWords,
  by: ClaimActor,
): Promise<void> {
  const next = trimmed(words);
  const proposal = readProposal(root, id);
  if (proposal?.problem !== undefined) {
    storeProposal(root, { ...proposal, problem: next });
    return;
  }
  const ledger = await openLedger(root);
  const { record, byteHash } = needed(ledger, id);
  const { themes: _themes, ...rest } = record;
  const changed = { ...rest, ...next, id };
  if (bytesOf(changed) === bytesOf(record)) return;
  await commitRecords(ledger, by, { kind: "synthesis", instrument: PAGE }, [
    { kind: "problem", record: changed, base: byteHash },
  ]);
}

/** Adds what other works say to a problem, all of it or none. */
export async function addProblemLinks(
  root: string,
  id: string,
  links: readonly NewProblemLink[],
  look: Look,
  by: ClaimActor,
): Promise<void> {
  const held = (await readProblems(root)).find((one) => one.id === id);
  if (held === undefined) throw new ClaimRefusal("No problem {id}.", { id });
  const ledger = await openLedger(root);
  const looked = await lookedFor(ledger, id, links, held.links, look);
  const proposal = readProposal(root, id);
  if (proposal?.problem !== undefined) {
    storeProposal(root, { ...proposal, links: [...proposal.links, ...looked] });
    return;
  }
  const [first, ...rest] = linkChanges(id, looked);
  if (first === undefined) return;
  await commitRecords(
    ledger,
    by,
    { kind: "synthesis", instrument: PAGE },
    [first, ...rest],
    usedBy(looked),
  );
}

/**
 * What changes which problems are in the list goes one after another in a library: two that are merged both ways at once,
 * or one that is removed while another is merged into it, would leave none of them in it.
 */
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(root: string, change: () => Promise<T>): Promise<T> {
  const done = (turns.get(root) ?? Promise.resolve()).then(change);
  turns.set(
    root,
    done.catch(() => undefined),
  );
  return done;
}

/** The person says that two problems are one: `other` is read with `id`, whose sentence and conditions stay. */
export const mergeProblems = (
  root: string,
  id: string,
  other: string,
  by: ClaimActor,
): Promise<void> => inTurn(root, () => merge(root, id, other, by));
async function merge(root: string, id: string, other: string, by: ClaimActor): Promise<void> {
  if (id === other) throw new ClaimRefusal("{id} is the same problem already.", { id });
  const ledger = await openLedger(root);
  needed(ledger, id);
  const { record, byteHash } = needed(ledger, other);
  await commitRecords(ledger, by, { kind: "synthesis", instrument: PAGE }, [
    {
      kind: "problem",
      record: { ...record, mergedInto: { id, by: by.actor, at: by.now.toISOString() } },
      base: byteHash,
    },
  ]);
  discardSame(root, id, other);
}

/** The person separates a problem that was merged: it is in the list again, with the works it had. */
export const splitProblem = (root: string, id: string, by: ClaimActor): Promise<void> =>
  inTurn(root, () => split(root, id, by));
async function split(root: string, id: string, by: ClaimActor): Promise<void> {
  checkId(id);
  const ledger = await openLedger(root);
  const kept = recordsOf(ledger, "problem").find((one) => one.record.id === id);
  if (kept === undefined || mergedInto(kept) === undefined || kept.record.withdrawn !== undefined)
    throw new ClaimRefusal("{id} is not merged with another problem.", { id });
  const { mergedInto: _mergedInto, ...record } = kept.record;
  await commitRecords(ledger, by, { kind: "synthesis", instrument: PAGE }, [
    { kind: "problem", record, base: kept.byteHash },
  ]);
}

/** The agent says that two problems of the record are one, and why. A person decides. */
export async function proposeSameProblem(
  root: string,
  id: string,
  other: string,
  why: string,
  by: ClaimActor,
): Promise<void> {
  if (id === other) throw new ClaimRefusal("A problem is not compared with itself.");
  if (why.trim() === "") throw new ClaimRefusal("Say why they are the same problem.");
  const kept = (await readProblems(root)).filter((one) => !one.proposed);
  for (const one of [id, other])
    if (!kept.some((problem) => problem.id === one))
      throw new ClaimRefusal("{id} is not a problem that the person kept.", { id: one });
  discardSame(root, id, other);
  const before = readProposal(root, id);
  storeProposal(root, {
    proposalVersion: 1,
    id,
    author: by.actor,
    at: by.now.toISOString(),
    links: [],
    ...before,
    same: [...(before?.same ?? []), { id: other, why: why.trim() }],
  });
}

/** What was proposed of the two goes, whichever it was said of. */
export function discardSame(root: string, id: string, other: string): void {
  for (const [one, two] of [
    [id, other],
    [other, id],
  ] as const) {
    const proposal = readProposal(root, one);
    if (proposal?.same?.some((said) => said.id === two) !== true) continue;
    const { same: _same, ...rest } = proposal;
    const same = proposal.same.filter((said) => said.id !== two);
    storeProposal(root, { ...rest, ...(same.length === 0 ? {} : { same }) });
  }
}

/**
 * The person takes a problem off the list. The record keeps it, and says who removed it. Those that were merged into it
 * are in the list again: the person removed this one, and not them.
 */
export const withdrawProblem = (root: string, id: string, by: ClaimActor): Promise<void> =>
  inTurn(root, () => withdraw(root, id, by));
async function withdraw(root: string, id: string, by: ClaimActor): Promise<void> {
  const ledger = await openLedger(root);
  const { record, byteHash } = needed(ledger, id);
  await commitRecords(ledger, by, { kind: "synthesis", instrument: PAGE }, [
    {
      kind: "problem",
      record: { ...record, withdrawn: { by: by.actor, at: by.now.toISOString() } },
      base: byteHash,
    },
    ...recordsOf(ledger, "problem").flatMap((one) => {
      if (mergedInto(one) !== id || one.record.withdrawn !== undefined) return [];
      const { mergedInto: _mergedInto, ...apart } = one.record;
      return [{ kind: "problem" as const, record: apart, base: one.byteHash }];
    }),
  ]);
  rmSync(proposalFile(root, id), { force: true });
}

/** What the agent found: a new problem, or more links of one that exists. Nothing enters the record. */
export async function proposeProblem(
  root: string,
  id: string,
  words: ProblemWords | undefined,
  links: readonly NewProblemLink[],
  look: Look,
  by: ClaimActor,
  readAgain?: ReadAgain,
): Promise<void> {
  checkId(id);
  if (links.length === 0) throw new ClaimRefusal("A proposal needs the words of a work.");
  const all = await readProblems(root);
  const held = all.find((one) => one.id === id);
  if (words === undefined && held === undefined) throw new ClaimRefusal("No problem {id}.", { id });
  if (words !== undefined && held !== undefined)
    throw new ClaimRefusal("{id} already exists.", { id });
  if (words !== undefined && !links.some(({ relation }) => relation === "poses"))
    throw new ClaimRefusal("A problem needs the words of a work that says it is not known.");
  const problem = words === undefined ? undefined : trimmed(words);
  // A model can make the same call twice in one task.
  const twin = problem && all.find((one) => asSaid(one) === asSaid(problem));
  if (twin !== undefined)
    throw new ClaimRefusal(
      "This problem is already in the project as {id}. What other works say about it is added to {id}.",
      { id: twin.id },
    );
  const looked = await lookedFor(await openLedger(root), id, links, held?.links ?? [], look);
  const missing = looked.find(({ check }) => check.outcome !== "pass");
  if (missing !== undefined)
    throw new ClaimRefusal("The quotation was not found in its source: {reason}", {
      reason: missing.check.reason,
    });
  const about = problem ?? held;
  const solutions = [...(held?.links ?? []), ...links].filter((one) => one.relation === "resolves");
  const read =
    readAgain === undefined || about === undefined
      ? looked
      : await Promise.all(
          looked.map(async (one): Promise<ProposedLink> => {
            if (!READ_AGAIN.includes(one.link.relation)) return one;
            const { subject, inputs } = one.check;
            const reading = await readAgain({
              link: one.link,
              subject,
              inputs,
              problem: about,
              solutions,
            });
            return reading === undefined ? one : { ...one, reading };
          }),
        );
  // Read after the wait: another proposal can have been added to this problem meanwhile.
  const before = readProposal(root, id);
  storeProposal(root, {
    proposalVersion: 1,
    id,
    author: by.actor,
    at: by.now.toISOString(),
    ...before,
    ...(problem === undefined ? {} : { problem }),
    links: [...(before?.links ?? []), ...read],
  });
}

/** The person keeps a proposal: the problem with its links, or one link of a problem that is in the record. */
export async function keepProposal(
  root: string,
  id: string,
  link: string | undefined,
  by: ClaimActor,
): Promise<void> {
  const ledger = await openLedger(root);
  const proposal = proposalWith(root, ledger, id, link);
  if (proposal === undefined) throw new ClaimRefusal("Nothing is proposed for {id}.", { id });
  if (proposal.problem !== undefined) {
    if (link !== undefined) throw new ClaimRefusal("{id} is kept whole.", { id });
    stillThere(ledger, proposal.links);
    await admit(ledger, id, proposal.problem, proposal.links, by);
    rmSync(proposalFile(root, id));
    return;
  }
  needed(ledger, id);
  const chosen = proposal.links.filter((one) => link === undefined || one.link.id === link);
  stillThere(ledger, chosen);
  const [first, ...rest] = linkChanges(proposal.id, chosen);
  if (first === undefined)
    throw link === undefined
      ? new ClaimRefusal("Nothing is proposed for {id}.", { id })
      : new ClaimRefusal("{id} has no proposed link {link}.", { id, link });
  await commitRecords(
    ledger,
    by,
    { kind: "synthesis", instrument: PAGE },
    [first, ...rest],
    usedBy(chosen),
  );
  storeProposal(root, {
    ...proposal,
    links: proposal.links.filter((one) => !chosen.includes(one)),
  });
}
/** What is proposed for a problem, or for one that is read with it: a work can have been found for either. */
function proposalWith(
  root: string,
  ledger: FileLedger,
  id: string,
  link: string | undefined,
): Proposal | undefined {
  const own = readProposal(root, id);
  if (link === undefined || own?.links.some((one) => one.link.id === link)) return own;
  return (
    mergedWith(recordsOf(ledger, "problem"), id)
      .map(({ record }) => readProposal(root, record.id))
      .find((one) => one?.links.some(({ link: { id } }) => id === link)) ?? own
  );
}
/** A passage was looked for in the reference as it was then: one that was edited since has to be looked for again. */
function stillThere(ledger: FileLedger, links: readonly ProposedLink[]): void {
  for (const { check } of links)
    for (const { kind, id, revision } of check.inputs)
      if (kind === "source" && ledger.entityByRef(kind, id)?.byteHash !== revision)
        throw new ClaimRefusal(
          "The reference {id} changed after its passage was found: ask for the problem again.",
          { id },
        );
}

/** The person discards a proposal, or one of its links. */
export async function discardProposal(root: string, id: string, link?: string): Promise<void> {
  const proposal =
    link === undefined
      ? readProposal(root, id)
      : proposalWith(root, await openLedger(root), id, link);
  if (proposal === undefined) throw new ClaimRefusal("Nothing is proposed for {id}.", { id });
  if (link === undefined) {
    rmSync(proposalFile(root, id));
    return;
  }
  const links = proposal.links.filter((one) => one.link.id !== link);
  if (links.length === proposal.links.length)
    throw new ClaimRefusal("{id} has no proposed link {link}.", { id, link });
  if (proposal.problem !== undefined && !links.some((one) => one.link.relation === "poses"))
    throw new ClaimRefusal("A problem needs the words of a work that says it is not known.");
  storeProposal(root, { ...proposal, links });
}
