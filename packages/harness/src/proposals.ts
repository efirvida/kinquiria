/**
 * Agent writes are proposals — ADR-0013 decision 4, ADR-0014 decision 5 (#184).
 *
 * `proposeChange` records what the agent wants to change and the revision of everything it read;
 * it changes no file and needs no person. `decideProposal` is a person's act: accept applies the
 * change only while every recorded revision still matches, otherwise it records the proposal as
 * stale with what changed and applies nothing. Proposals and decisions are create-only files, so
 * history is never rewritten. A decision never edits its proposal. Undoing a decision is one more
 * act of the person: `undoDecision` puts the text back and offers the same change as a new proposal.
 */

import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import {
  type ProposalChange,
  type ProposalDecisionRecord,
  type ProposalRead,
  type ProposalRecord,
  validateProposal,
  validateProposalDecision,
} from "@kinquiria/core";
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
}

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
function writeAtomic(file: string, content: string): void {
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

/** Index of the quote with its context; it must occur exactly once. */
function locate(content: string, change: Extract<ProposalChange, { type: "replace" }>): number {
  const needle = change.prefix + change.quote + change.suffix;
  const first = content.indexOf(needle);
  if (first < 0) throw new Error("the quoted text was not found in the target");
  if (content.indexOf(needle, first + 1) >= 0)
    throw new Error("the quoted text occurs more than once; add prefix or suffix context");
  return first + change.prefix.length;
}

function apply(content: string | undefined, change: ProposalChange): string {
  if (change.type === "create") return change.content;
  if (content === undefined) throw new Error("the target does not exist");
  const at = locate(content, change);
  return content.slice(0, at) + change.replacement + content.slice(at + change.quote.length);
}

function load<T>(dir: string, validate: (v: unknown) => readonly unknown[]): T[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as T)
    .filter((record) => validate(record).length === 0);
}

function changedReads(location: Location, reads: readonly ProposalRead[]) {
  return reads
    .map((read) => ({
      path: read.path,
      recorded: read.revision,
      current: revisionOf(workspacePath(location.workspace, read.path)),
    }))
    .filter((r) => r.recorded !== r.current);
}

export async function proposeChange(
  request: Location & {
    readonly target: string;
    readonly change: ProposalChange;
    /** Other workspace files the proposal was based on; their revisions are recorded too. */
    readonly alsoRead?: readonly string[];
    readonly rationale?: string;
  },
  context: { readonly now?: () => Date; readonly author?: string } = {},
): Promise<ProposalView> {
  const file = checkTarget(request, request.target);
  const current = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  if (request.change?.type === "create" && current !== undefined)
    throw new Error("the target already exists; propose a replace instead");
  apply(current, request.change); // fails now if the change has no unique place to go
  const reads: ProposalRead[] = [request.target, ...(request.alsoRead ?? [])]
    .filter((path, i, all) => all.indexOf(path) === i)
    .map((path) => ({ path, revision: revisionOf(workspacePath(request.workspace, path)) }));
  const proposal: ProposalRecord = {
    schemaVersion: 1,
    kind: "proposal",
    id: `P-${randomUUID()}`,
    ts: (context.now?.() ?? new Date()).toISOString(),
    author: { id: context.author ?? PROPOSAL_ACTOR, kind: "agent" },
    target: { path: request.target },
    change: request.change,
    reads,
    ...(request.rationale ? { rationale: request.rationale } : {}),
  };
  const problems = validateProposal(proposal);
  if (problems.length) throw new Error(`invalid proposal: ${JSON.stringify(problems)}`);
  writeOnce(join(dirs(request).proposals, `${proposal.id}.json`), proposal);
  return { proposal, status: "pending" };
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
    return {
      proposal,
      status: "pending",
      inputsChanged: changedReads(request, proposal.reads).length > 0,
    };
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
    const changed = changedReads(request, proposal.reads);
    if (changed.length)
      return {
        status: "stale",
        decision: record({ ...header, decidedBy: "system", decision: "stale", changed }),
      };
  }

  const file = checkTarget(request, proposal.target.path);
  const before = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const after = request.decision === "accept" ? apply(before, proposal.change) : undefined;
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
  const late = changedReads(request, proposal.reads);
  if (late.length)
    return {
      status: "stale",
      decision: record({ ...header, decidedBy: "system", decision: "stale", changed: late }),
    };
  writeAtomic(file, after as string);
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
 * decision left it; a rejected one touches nothing. Either way the same change is proposed again as a new record: the old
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
  if (
    changedReads(request, others).length > 0 ||
    (reverted && revisionOf(file) !== decision.resultRevision)
  )
    throw new Error("the text changed after the decision, so it cannot be undone");
  if (reverted) {
    const after = readFileSync(file, "utf8");
    // The change was made at the one place its context was, and the file has not moved since.
    const back = [...occurrences(after, change.prefix + change.replacement + change.suffix)]
      .map((at) => at + change.prefix.length)
      .map((at) => after.slice(0, at) + change.quote + after.slice(at + change.replacement.length))
      .find((before) => apply(before, change) === after);
    if (back === undefined) throw new Error("the accepted text was not found in the file");
    if (!(await context.ui.confirm("Undo the accepted change?", target.path)))
      throw new Error("not confirmed");
    writeAtomic(file, back);
  }
  const again = await proposeChange(
    {
      workspace: request.workspace,
      proposalsRoot: request.proposalsRoot,
      target: target.path,
      change,
      alsoRead: proposal.reads.map((read) => read.path),
      ...(proposal.rationale === undefined ? {} : { rationale: proposal.rationale }),
    },
    { author: proposal.author.id, ...(context.now === undefined ? {} : { now: context.now }) },
  );
  return { proposal: again.proposal, reverted };
}

function* occurrences(content: string, needle: string): Generator<number> {
  for (let at = content.indexOf(needle); at >= 0; at = content.indexOf(needle, at + 1)) yield at;
}
