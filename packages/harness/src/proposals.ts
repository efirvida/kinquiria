/**
 * Agent writes are proposals — ADR-0013 decision 4, ADR-0014 decision 5 (#184).
 *
 * `proposeChange` records what the agent wants to change and the revision of everything it read;
 * it changes no file and needs no person. `decideProposal` is a person's act: accept applies the
 * change only while every recorded revision still matches, otherwise it records the proposal as
 * stale with what changed and applies nothing. Proposals and decisions are create-only files, so
 * history is never rewritten. A decision never edits its proposal. Undoing a decision is one more
 * act of the person: `undoDecision` puts the text back and offers the same change as a new proposal.
 *
 * In a manuscript (`.tex`) a change is bound to its words and not to the whole file, a person may suggest too, and what the
 * agent suggests is checked against the text before and after it (ADR-0034, amendment of 2026-12-24; ADR-0022 decision 2).
 */

import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import {
  type ProposalAnchor,
  type ProposalCard,
  type ProposalChange,
  type ProposalDecisionRecord,
  type ProposalRead,
  type ProposalRecord,
  validateProposal,
  validateProposalDecision,
} from "@kinquiria/core";
import {
  anchorOf,
  decodeText,
  encodeText,
  type InvariantChange,
  invariantChanges,
  missingIn,
  placeOfReplacement,
  type Translated,
} from "@kinquiria/formats";
import { workspacePath } from "./pdf.js";
import type { ConfirmUi } from "./write-tools.js";

export const PROPOSAL_ACTOR = "agent:harness";
export type ProposalStatus = "pending" | "accepted" | "rejected" | "stale";

export interface ProposalView {
  readonly proposal: ProposalRecord;
  readonly status: ProposalStatus;
  readonly decision?: ProposalDecisionRecord;
  /** For a pending proposal: true when some read item no longer has its recorded revision. */
  readonly inputsChanged?: boolean;
  /** For a waiting change of the agent to a manuscript, in its place: what it changes that a rewording may not. */
  readonly invariants?: readonly InvariantChange[];
}

/**
 * It cannot be accepted: it repeats words of a source (ADR-0080 decision 6), or it changes something a rewording may not and
 * no words of the person asked for it. One that is decided or out of date is not blocked, it is that.
 */
export const isBlocked = ({ proposal, status, inputsChanged, invariants }: ProposalView): boolean =>
  ((invariants?.length ?? 0) > 0 && proposal.asked === undefined) ||
  (proposal.repeats !== undefined && status === "pending" && inputsChanged !== true);

interface Location {
  readonly workspace: string;
  /** Workspace-relative directory holding `proposals/*.json` and `decisions/*.json`. */
  readonly proposalsRoot: string;
}

/** Paths a proposal may never target: the record's own internals. */
const FORBIDDEN = [/(^|\/)ledger\/journal(\/|$)/, /(^|\/)\.git(\/|$)/, /(^|\/)node_modules(\/|$)/];

function revisionOf(file: string): string {
  if (!existsSync(file)) return "absent";
  return `sha256:${createHash("sha256").update(readFileSync(file)).digest("hex")}`;
}

function dirs(location: Location): { root: string; proposals: string; decisions: string } {
  const root = workspacePath(location.workspace, location.proposalsRoot);
  return { root, proposals: join(root, "proposals"), decisions: join(root, "decisions") };
}

/** Create-only write: a record that exists is never replaced. */
function writeOnce(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
}

/** Write bytes through a temporary file and a rename, so a reader never sees half a file. */
function writeAtomic(file: string, content: string | Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temporary, content, { flag: "wx" });
  renameSync(temporary, file);
}

function checkTarget(location: Location, target: string): string {
  const file = workspacePath(location.workspace, target);
  const rel = relative(workspacePath(location.workspace, "."), file).split(sep).join("/");
  const internals = relative(workspacePath(location.workspace, "."), dirs(location).root)
    .split(sep)
    .join("/");
  if (rel === internals || rel.startsWith(`${internals}/`) || FORBIDDEN.some((re) => re.test(rel)))
    throw new Error(`${target} is not a proposal target: it belongs to the record's internals`);
  return file;
}

type Bound = Pick<ProposalRecord, "target" | "change" | "reads" | "anchor">;

/** Where the quote is: once in the text with its context or, with an anchor, in its place. */
function locate(
  content: string,
  change: Extract<ProposalChange, { type: "replace" }>,
  anchor: ProposalAnchor | undefined,
): number {
  const place = placeOfReplacement(content, change, anchor);
  if (place !== undefined) return place.from;
  throw new Error(
    content.includes(change.prefix + change.quote + change.suffix)
      ? "the quoted text occurs more than once; add prefix or suffix context"
      : "the quoted text was not found in the target",
  );
}

function apply(
  content: string | undefined,
  { change, anchor }: Pick<Bound, "change" | "anchor">,
): string {
  if (change.type === "create") return change.content;
  if (content === undefined) throw new Error("the target does not exist");
  const at = locate(content, change, anchor);
  return content.slice(0, at) + change.replacement + content.slice(at + change.quote.length);
}

const isManuscript = (path: string) => path.toLowerCase().endsWith(".tex");
/** The text of a file in the encoding it has; bytes that are no text have no place for a change of words. */
const textOf = (file: string): string | undefined => {
  if (!existsSync(file)) return undefined;
  const read = decodeText(readFileSync(file));
  if (read === undefined) throw new Error("the target is not a text file");
  return read.text;
};
/** Writes the text the way the file that is there is written; a new one is UTF-8. */
function writeText(file: string, text: string): void {
  const encoding =
    (existsSync(file) ? decodeText(readFileSync(file))?.encoding : undefined) ?? "utf-8";
  const missing = missingIn(text, encoding);
  if (missing !== undefined)
    throw new Error(`the file is written in Latin 1, which does not have “${missing}”`);
  writeAtomic(file, encodeText(text, encoding));
}

function load<T>(dir: string, validate: (v: unknown) => readonly unknown[]): T[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as T)
    .filter((record) => validate(record).length === 0);
}

function changedRevisions(location: Location, reads: readonly ProposalRead[]) {
  return reads
    .map((read) => ({
      path: read.path,
      recorded: read.revision,
      current: revisionOf(workspacePath(location.workspace, read.path)),
    }))
    .filter((r) => r.recorded !== r.current);
}

/** What changed of what the proposal was made on: an anchored change asks of its target only that the words are there. */
function changedReads(location: Location, { target, change, reads, anchor }: Bound) {
  return changedRevisions(location, reads).filter(({ path }) => {
    if (path !== target.path || anchor === undefined || change.type !== "replace") return true;
    const text = textOf(workspacePath(location.workspace, path));
    return text === undefined || placeOfReplacement(text, change, anchor) === undefined;
  });
}

/** The revision of every item a change was made on, the target first. */
const readsOf = (location: Location, paths: readonly string[]): ProposalRead[] =>
  paths
    .filter((path, i, all) => all.indexOf(path) === i)
    .map((path) => ({ path, revision: revisionOf(workspacePath(location.workspace, path)) }));

function checked(proposal: ProposalRecord): ProposalRecord {
  const problems = validateProposal(proposal);
  if (problems.length) throw new Error(`invalid proposal: ${JSON.stringify(problems)}`);
  return proposal;
}

const fileOf = (location: Location, id: string) => join(dirs(location).proposals, `${id}.json`);

export async function proposeChange(
  request: Location & {
    readonly target: string;
    readonly change: ProposalChange;
    /** Other workspace files the proposal was based on; their revisions are recorded too. */
    readonly alsoRead?: readonly string[];
    readonly rationale?: string;
    /** The place of the quote, when the caller knows it; a manuscript's is made from its only place otherwise. */
    readonly anchor?: ProposalAnchor;
    readonly asked?: string;
    readonly card?: ProposalCard;
    readonly language?: string;
    readonly sourceLanguage?: string;
    readonly model?: string;
    readonly promptVersion?: string;
    /** The words of a source that the change repeats: it is kept to be seen, and it cannot be accepted. */
    readonly repeats?: ProposalRecord["repeats"];
  },
  context: { readonly now?: () => Date; readonly author?: ProposalRecord["author"] } = {},
): Promise<ProposalView> {
  const file = checkTarget(request, request.target);
  const current = textOf(file);
  if (request.change?.type === "create" && current !== undefined)
    throw new Error("the target already exists; propose a replace instead");
  const { change, target } = request;
  apply(current, request); // fails now if the change has no unique place to go
  const anchor =
    request.anchor ??
    (change.type === "replace" && current !== undefined && isManuscript(target)
      ? ((at: number) => anchorOf(current, at, at + change.quote.length))(
          locate(current, change, undefined),
        )
      : undefined);
  const proposal = checked({
    schemaVersion: 1,
    kind: "proposal",
    id: `P-${randomUUID()}`,
    ts: (context.now?.() ?? new Date()).toISOString(),
    author: context.author ?? { id: PROPOSAL_ACTOR, kind: "agent" },
    target: { path: target },
    change,
    reads: readsOf(request, [target, ...(request.alsoRead ?? [])]),
    ...(request.rationale ? { rationale: request.rationale } : {}),
    ...(anchor === undefined ? {} : { anchor }),
    ...(request.asked === undefined ? {} : { asked: request.asked }),
    ...(request.card === undefined ? {} : { card: request.card }),
    ...(request.language === undefined ? {} : { language: request.language }),
    ...(request.sourceLanguage === undefined ? {} : { sourceLanguage: request.sourceLanguage }),
    ...(request.model === undefined ? {} : { model: request.model }),
    ...(request.promptVersion === undefined ? {} : { promptVersion: request.promptVersion }),
    ...(request.repeats === undefined || request.repeats.length === 0
      ? {}
      : { repeats: request.repeats }),
  });
  writeOnce(fileOf(request, proposal.id), proposal);
  return viewOf(request, proposal);
}

/** A waiting proposal as it stands now against the files. */
function viewOf(location: Location, proposal: ProposalRecord): ProposalView {
  const inputsChanged = changedReads(location, proposal).length > 0;
  const { author, target } = proposal;
  if (inputsChanged || author.kind !== "agent" || !isManuscript(target.path))
    return { proposal, status: "pending", inputsChanged };
  const before = textOf(workspacePath(location.workspace, target.path));
  return {
    proposal,
    status: "pending",
    inputsChanged,
    ...(before === undefined
      ? {}
      : {
          invariants: invariantChanges(
            before,
            apply(before, proposal),
            translatedIn(before, proposal),
          ),
        }),
  };
}

/** The passage a proposal puts in another language, for the check of its numbers. */
function translatedIn(
  content: string,
  { change, anchor, language, sourceLanguage }: ProposalRecord,
): Translated | undefined {
  if (language === undefined || change.type !== "replace") return undefined;
  return {
    from: sourceLanguage,
    to: language,
    start: locate(content, change, anchor),
    before: change.quote.length,
    after: change.replacement.length,
  };
}

/** The person's own proposal that still waits; one of somebody else, or decided, is not theirs to change. */
function ownWaiting(location: Location, id: string, author: string): ProposalRecord {
  const view = listProposals(location).proposals.find((one) => one.proposal.id === id);
  if (view === undefined) throw new Error(`no proposal ${id}`);
  if (view.decision) throw new Error(`proposal ${id} is already decided (${view.status})`);
  if (view.proposal.author.kind !== "person" || view.proposal.author.id !== author)
    throw new Error(`proposal ${id} is of somebody else`);
  return view.proposal;
}

/**
 * What a person suggests instead of editing (ADR-0034, amendment of 2026-12-24): a draft of theirs, so with `id` it is written
 * over the one there is. It is kept also when its words are not in the text any more; it is out of date then, and nothing
 * the person wrote is lost.
 */
export function suggestChange(
  request: Location & {
    readonly id?: string;
    readonly target: string;
    readonly change: Extract<ProposalChange, { type: "replace" }>;
    readonly anchor: ProposalAnchor;
  },
  context: { readonly author: string; readonly now?: () => Date },
): ProposalRecord {
  checkTarget(request, request.target);
  const earlier =
    request.id === undefined ? undefined : ownWaiting(request, request.id, context.author);
  const proposal = checked({
    schemaVersion: 1,
    kind: "proposal",
    id: earlier?.id ?? `P-${randomUUID()}`,
    ts: earlier?.ts ?? (context.now?.() ?? new Date()).toISOString(),
    author: { id: context.author, kind: "person" },
    target: { path: request.target },
    change: request.change,
    reads: readsOf(request, [request.target]),
    anchor: request.anchor,
  });
  if (earlier === undefined) writeOnce(fileOf(request, proposal.id), proposal);
  else writeAtomic(fileOf(request, proposal.id), `${JSON.stringify(proposal, null, 2)}\n`);
  return proposal;
}

/**
 * A suggestion that somebody made on a copy of the manuscript (ADR-0086 decision 10), kept under the id it was made with. The
 * same one again changes nothing, and neither does one that was decided; a later wording of one that waits takes its place.
 */
export function receiveSuggestion(
  request: Location & {
    readonly id: string;
    readonly ts: string;
    readonly target: string;
    readonly change: Extract<ProposalChange, { type: "replace" }>;
    readonly anchor: ProposalAnchor;
  },
  context: { readonly author: string },
): "added" | "changed" | "known" {
  checkTarget(request, request.target);
  const there = listProposals(request).proposals.find(({ proposal }) => proposal.id === request.id);
  const proposal = checked({
    schemaVersion: 1,
    kind: "proposal",
    id: request.id,
    ts: request.ts,
    author: { id: context.author, kind: "person" },
    target: { path: request.target },
    change: request.change,
    reads: readsOf(request, [request.target]),
    anchor: request.anchor,
  });
  if (there === undefined) {
    writeOnce(fileOf(request, proposal.id), proposal);
    return "added";
  }
  const { author, change } = there.proposal;
  if (
    there.decision !== undefined ||
    author.id !== context.author ||
    JSON.stringify(change) === JSON.stringify(request.change)
  )
    return "known";
  writeAtomic(fileOf(request, proposal.id), `${JSON.stringify(proposal, null, 2)}\n`);
  return "changed";
}

/** A person takes back a suggestion of theirs that nobody decided. */
export function withdrawSuggestion(
  request: Location & { readonly id: string },
  context: { readonly author: string },
): void {
  rmSync(fileOf(request, ownWaiting(request, request.id, context.author).id));
}

/** A file of the project got another path: the proposals that wait go with it. Their words stay as they were. */
export function moveProposals(request: Location, moved: (path: string) => string): void {
  for (const { proposal } of listProposals({ ...request, status: "pending" }).proposals) {
    const next = {
      ...proposal,
      target: { path: moved(proposal.target.path) },
      reads: proposal.reads.map((read) => ({ ...read, path: moved(read.path) })),
    };
    if (JSON.stringify(next) !== JSON.stringify(proposal))
      writeAtomic(fileOf(request, proposal.id), `${JSON.stringify(checked(next), null, 2)}\n`);
  }
}

export function listProposals(request: Location & { readonly status?: ProposalStatus }): {
  proposals: readonly ProposalView[];
} {
  const { proposals, decisions } = dirs(request);
  const decided = new Map(
    load<ProposalDecisionRecord>(decisions, validateProposalDecision).map((d) => [d.proposalId, d]),
  );
  const views = load<ProposalRecord>(proposals, validateProposal).map((proposal): ProposalView => {
    const decision = decided.get(proposal.id);
    if (decision) return { proposal, status: decision.decision, decision };
    return viewOf(request, proposal);
  });
  return { proposals: request.status ? views.filter((v) => v.status === request.status) : views };
}

export async function decideProposal(
  request: Location & {
    readonly proposalId: string;
    readonly decision: "accept" | "reject";
    readonly reason?: string;
  },
  context: { readonly ui: ConfirmUi; readonly now?: () => Date },
): Promise<{ status: ProposalStatus; decision?: ProposalDecisionRecord }> {
  if (!context.ui.hasUI)
    throw new Error(
      "deciding a proposal needs a person to confirm it; this session has no interactive user",
    );
  const view = (await listProposals(request)).proposals.find(
    (v) => v.proposal.id === request.proposalId,
  );
  if (!view) throw new Error(`no proposal ${request.proposalId}`);
  if (view.decision)
    throw new Error(`proposal ${request.proposalId} is already decided (${view.status})`);
  const { proposal } = view;
  const ts = (context.now?.() ?? new Date()).toISOString();
  const record = (decision: ProposalDecisionRecord): ProposalDecisionRecord => {
    const problems = validateProposalDecision(decision);
    if (problems.length) throw new Error(`invalid decision: ${JSON.stringify(problems)}`);
    writeOnce(join(dirs(request).decisions, `${decision.proposalId}.json`), decision);
    return decision;
  };
  const header = {
    schemaVersion: 1,
    kind: "proposal-decision",
    id: `D-${randomUUID()}`,
    proposalId: proposal.id,
    ts,
  } as const;

  if (request.decision === "accept") {
    const changed = changedReads(request, proposal);
    if (changed.length)
      return {
        status: "stale",
        decision: record({ ...header, decidedBy: "system", decision: "stale", changed }),
      };
    if (isBlocked(view))
      throw new Error(
        proposal.repeats === undefined
          ? "it changes something a rewording may not, and the person did not ask for it"
          : "it repeats words of a source",
      );
  }

  const file = checkTarget(request, proposal.target.path);
  const before = textOf(file);
  const after = request.decision === "accept" ? apply(before, proposal) : undefined;
  const summary =
    proposal.change.type === "replace"
      ? `${proposal.target.path}\n\n- ${proposal.change.quote}\n+ ${proposal.change.replacement}`
      : `${proposal.target.path} (new file, ${Buffer.byteLength(proposal.change.content)} bytes)`;
  const why = proposal.rationale ? `\n\nReason given: ${proposal.rationale}` : "";
  const title =
    request.decision === "accept"
      ? "Apply the agent's proposed change?"
      : "Reject the agent's proposal?";
  if (!(await context.ui.confirm(title, `${summary}${why}`))) return { status: "pending" };

  if (request.decision === "reject")
    return {
      status: "rejected",
      decision: record({
        ...header,
        decidedBy: "person",
        decision: "rejected",
        ...(request.reason ? { reason: request.reason } : {}),
      }),
    };

  // Re-check after the dialog: the file may have changed while the person was deciding.
  const late = changedReads(request, proposal);
  if (late.length)
    return {
      status: "stale",
      decision: record({ ...header, decidedBy: "system", decision: "stale", changed: late }),
    };
  // An anchored change goes into the text as it is now, which may have moved around its words.
  writeText(
    file,
    proposal.anchor === undefined ? (after as string) : apply(textOf(file), proposal),
  );
  return {
    status: "accepted",
    decision: record({
      ...header,
      decidedBy: "person",
      decision: "accepted",
      resultRevision: revisionOf(file),
      agentWritten: proposal.author.kind === "agent",
      ...(request.reason ? { reason: request.reason } : {}),
    }),
  };
}

/**
 * A person takes back their decision. An accepted change is taken out of the file, only while the file is exactly as the
 * decision left it or, for an anchored change, while its words are still in their place; a rejected one touches nothing. Either way the same change is proposed again as a new record: the old
 * proposal and its decision stay as they were. A change that made a file, and one decided by the system (stale), have no way
 * back here.
 */
export async function undoDecision(
  request: Location & { readonly proposalId: string },
  context: { readonly ui: ConfirmUi; readonly now?: () => Date },
): Promise<{ proposal: ProposalRecord; reverted: boolean }> {
  if (!context.ui.hasUI) throw new Error("undoing a decision needs a person");
  const view = listProposals(request).proposals.find((v) => v.proposal.id === request.proposalId);
  if (!view) throw new Error(`no proposal ${request.proposalId}`);
  const { proposal, decision } = view;
  if (decision?.decidedBy !== "person")
    throw new Error(`proposal ${request.proposalId} has no decision of a person to undo`);
  const { change, target } = proposal;
  if (change.type !== "replace") throw new Error("a file that was created is not undone here");
  const file = checkTarget(request, target.path);
  const reverted = decision.decision === "accepted";
  const others = proposal.reads.filter((read) => !reverted || read.path !== target.path);
  const untouched = revisionOf(file) === decision.resultRevision;
  if (
    changedRevisions(request, others).length > 0 ||
    (reverted && !untouched && proposal.anchor === undefined)
  )
    throw new Error("the text changed after the decision, so it cannot be undone");
  if (reverted) {
    const after = textOf(file) ?? "";
    // The change was made at the one place its context was, and the file has not moved since.
    // The words now there, with what was around them on one side at least when that is known.
    const { prefix, suffix } = proposal.anchor ?? change;
    const [before, behind] = proposal.anchor
      ? [prefix.slice(-24), suffix.slice(0, 24)]
      : [prefix, suffix];
    const sides = proposal.anchor
      ? [
          [before, ""],
          ["", behind],
        ]
      : [[before, behind]];
    const back = sides
      .flatMap(([left = "", right = ""]) =>
        left + change.replacement + right === ""
          ? []
          : [...occurrences(after, left + change.replacement + right)].map(
              (at) => at + left.length,
            ),
      )
      .map((at) => after.slice(0, at) + change.quote + after.slice(at + change.replacement.length))
      .find((before) => {
        try {
          return apply(before, proposal) === after;
        } catch {
          return false; // Another place of the same words.
        }
      });
    if (back === undefined)
      throw new Error("the text changed after the decision, so it cannot be undone");
    if (!(await context.ui.confirm("Undo the accepted change?", target.path)))
      throw new Error("not confirmed");
    writeText(file, back);
  }
  const again = await proposeChange(
    {
      workspace: request.workspace,
      proposalsRoot: request.proposalsRoot,
      target: target.path,
      change,
      alsoRead: proposal.reads.map((read) => read.path),
      ...(proposal.rationale === undefined ? {} : { rationale: proposal.rationale }),
      ...(proposal.anchor === undefined ? {} : { anchor: proposal.anchor }),
      ...(proposal.asked === undefined ? {} : { asked: proposal.asked }),
      ...(proposal.card === undefined ? {} : { card: proposal.card }),
      ...(proposal.language === undefined ? {} : { language: proposal.language }),
      ...(proposal.sourceLanguage === undefined ? {} : { sourceLanguage: proposal.sourceLanguage }),
      ...(proposal.model === undefined ? {} : { model: proposal.model }),
      ...(proposal.promptVersion === undefined ? {} : { promptVersion: proposal.promptVersion }),
      ...(proposal.repeats === undefined ? {} : { repeats: proposal.repeats }),
    },
    { author: proposal.author, ...(context.now === undefined ? {} : { now: context.now }) },
  );
  return { proposal: again.proposal, reverted };
}

function* occurrences(content: string, needle: string): Generator<number> {
  for (let at = content.indexOf(needle); at >= 0; at = content.indexOf(needle, at + 1)) yield at;
}
