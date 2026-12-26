/**
 * Open problems (ADR-0017): what a source says is not known, in its words, and what later sources did about it. No status
 * is stored: a problem is not "open" or "solved" here, it has links, and a view says how many of each there are.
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
  if (!/^P-\d+$/.test(id)) throw new ClaimRefusal(`no problem ${id}`);
};
const proposalFile = (root: string, id: string): string => {
  checkId(id);
  return join(root, PROPOSED, `${id}.json`);
};
function readProposal(root: string, id: string): Proposal | undefined {
  const file = proposalFile(root, id);
  if (!existsSync(file)) return undefined;
  try {
    const read = JSON.parse(readFileSync(file, "utf8")) as Proposal;
    return read.proposalVersion === 1 && read.id === id && Array.isArray(read.links)
      ? read
      : undefined;
  } catch {
    return undefined;
  }
}
function storeProposal(root: string, proposal: Proposal): void {
  const file = proposalFile(root, proposal.id);
  if (proposal.problem === undefined && proposal.links.length === 0) {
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
    throw new ClaimRefusal("a problem needs a sentence that says what is not known");
  if (words.scope === "")
    throw new ClaimRefusal("a problem needs what it applies to: a solution is judged under it");
  if (words.text.length > MAX_PROBLEM_TEXT || words.scope.length > MAX_PROBLEM_TEXT)
    throw new ClaimRefusal(`a problem has at most ${MAX_PROBLEM_TEXT} characters`);
  return { ...words, ...(themes.length === 0 ? {} : { themes: [...new Set(themes)] }) };
};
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
const inForce = ({ record }: Kept): boolean => record.withdrawn === undefined;

const readingOf = ({ outcome, reason }: CheckRecord): LinkReading => ({ outcome, reason });

/** The ledger opened only to be read; none when the library keeps nothing yet. */
async function toRead(root: string): Promise<FileLedger | undefined> {
  if (!existsSync(join(root, "ledger", "journal"))) return undefined;
  const ledger = new FileLedger(root, { readOnly: true });
  await ledger.reindex({ diagnose: false });
  return ledger;
}

/** The problems of a library, by number. Reading creates and writes nothing. */
export async function readProblems(root: string): Promise<readonly Problem[]> {
  const waiting = proposals(root);
  const ledger = await toRead(root);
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
  const kept = ledger === undefined ? [] : recordsOf(ledger, "problem").filter(inForce);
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
  const problems: Problem[] = kept.map(({ record }) => ({
    id: record.id,
    ...words(record as unknown as ProblemWords),
    proposed: false,
    links: [
      ...links
        .filter((one) => one.record.problemId === record.id)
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
      ...(
        waiting.find(({ id, problem }) => id === record.id && problem === undefined)?.links ?? []
      ).map(linkOf),
    ],
  }));
  const taken = new Set(
    ledger === undefined ? [] : recordsOf(ledger, "problem").map((one) => one.record.id),
  );
  for (const { id, problem, links: own } of waiting)
    if (problem !== undefined && !taken.has(id))
      problems.push({ id, ...words(problem), proposed: true, links: own.map(linkOf) });
  return problems.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
}

/** Every id a library has used, so that no problem takes the number of one that was removed. */
export async function problemIds(root: string): Promise<readonly string[]> {
  const ledger = await toRead(root);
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
      throw new ClaimRefusal(`a source does not "${relation}" a problem`);
    const revision = ledger.entityByRef(target.kind, target.id)?.byteHash;
    if (revision === undefined) throw new ClaimRefusal(`the library has no reference ${target.id}`);
    const link = {
      id: `L-${randomUUID()}`,
      relation,
      target,
      locator,
      ...(note === undefined ? {} : { note }),
    };
    if (taken.has(place(link))) throw new ClaimRefusal(`that passage is already in ${problemId}`);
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
    throw new ClaimRefusal(
      `only passages that were found in their source are kept: ${missing.check.reason}`,
    );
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
    throw new ClaimRefusal("a problem needs the words of a work that says it is not known");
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
  if (kept === undefined) throw new ClaimRefusal(`no problem ${id}`);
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
  if (held === undefined) throw new ClaimRefusal(`no problem ${id}`);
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

/** The person takes a problem off the list. The record keeps it, and says who removed it. */
export async function withdrawProblem(root: string, id: string, by: ClaimActor): Promise<void> {
  const ledger = await openLedger(root);
  const { record, byteHash } = needed(ledger, id);
  await commitRecords(ledger, by, { kind: "synthesis", instrument: PAGE }, [
    {
      kind: "problem",
      record: { ...record, withdrawn: { by: by.actor, at: by.now.toISOString() } },
      base: byteHash,
    },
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
  if (links.length === 0) throw new ClaimRefusal("a proposal needs the words of a work");
  const held = (await readProblems(root)).find((one) => one.id === id);
  if (words === undefined && held === undefined) throw new ClaimRefusal(`no problem ${id}`);
  if (words !== undefined && held !== undefined) throw new ClaimRefusal(`${id} already exists`);
  if (words !== undefined && !links.some(({ relation }) => relation === "poses"))
    throw new ClaimRefusal("a problem needs the words of a work that says it is not known");
  const problem = words === undefined ? undefined : trimmed(words);
  const looked = await lookedFor(await openLedger(root), id, links, held?.links ?? [], look);
  const missing = looked.find(({ check }) => check.outcome !== "pass");
  if (missing !== undefined)
    throw new ClaimRefusal(`the quotation was not found in its source: ${missing.check.reason}`);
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
  const proposal = readProposal(root, id);
  if (proposal === undefined) throw new ClaimRefusal(`nothing is proposed for ${id}`);
  const ledger = await openLedger(root);
  if (proposal.problem !== undefined) {
    if (link !== undefined) throw new ClaimRefusal(`${id} is kept whole`);
    stillThere(ledger, proposal.links);
    await admit(ledger, id, proposal.problem, proposal.links, by);
    rmSync(proposalFile(root, id));
    return;
  }
  needed(ledger, id);
  const chosen = proposal.links.filter((one) => link === undefined || one.link.id === link);
  stillThere(ledger, chosen);
  const [first, ...rest] = linkChanges(id, chosen);
  if (first === undefined) throw new ClaimRefusal(`${id} has no proposed link ${link}`);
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
/** A passage was looked for in the reference as it was then: one that was edited since has to be looked for again. */
function stillThere(ledger: FileLedger, links: readonly ProposedLink[]): void {
  for (const { check } of links)
    for (const { kind, id, revision } of check.inputs)
      if (kind === "source" && ledger.entityByRef(kind, id)?.byteHash !== revision)
        throw new ClaimRefusal(
          `the reference ${id} changed after its passage was found: ask for the problem again`,
        );
}

/** The person discards a proposal, or one of its links. */
export function discardProposal(root: string, id: string, link?: string): void {
  const proposal = readProposal(root, id);
  if (proposal === undefined) throw new ClaimRefusal(`nothing is proposed for ${id}`);
  if (link === undefined) {
    rmSync(proposalFile(root, id));
    return;
  }
  const links = proposal.links.filter((one) => one.link.id !== link);
  if (links.length === proposal.links.length)
    throw new ClaimRefusal(`${id} has no proposed link ${link}`);
  if (proposal.problem !== undefined && !links.some((one) => one.link.relation === "poses"))
    throw new ClaimRefusal("a problem needs the words of a work that says it is not known");
  storeProposal(root, { ...proposal, links });
}
