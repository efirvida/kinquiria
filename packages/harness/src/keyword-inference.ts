/**
 * Keywords an agent infers from a source's metadata (ADR-0011 decision 4, ADR-0038).
 *
 * The agent reads title, abstract, venue and subjects and proposes keywords the source does not
 * declare. Each proposal names the metadata field that supports it and quotes the words there; a
 * quote that is not in that field is refused. A proposal is a pending line in the library's append-only
 * `vocabulary/inferred.jsonl`: the source is never edited and nothing is accepted by the agent. Only
 * a person's `decideInferredKeyword` accept writes the keyword (`recordInferredKeyword`, origin
 * `inferred`), after which `keywords.provenance` counts it. An abstention (no keywords for a source) is an answer.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LibraryCatalog, readLibraryManifest, sourceViews } from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { recordInferredKeyword, withdrawKeyword } from "./keyword-assertions.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { assertLibraryWritable } from "./project-libraries.js";

export const INFERRED_FILE = "vocabulary/inferred.jsonl";
export const INFERENCE_FIELDS = ["title", "abstract", "venue", "subjects"] as const;
export type InferenceField = (typeof INFERENCE_FIELDS)[number];
/** Sources one request may cover, and keywords one source may get. */
export const MAX_INFERENCE_BATCH = 25;
export const MAX_KEYWORDS_PER_SOURCE = 8;

/** The metadata of one source the agent is shown. */
export interface InferenceSource {
  readonly qualifiedRef: string;
  readonly title: string;
  readonly abstract?: string;
  readonly venue?: string;
  readonly subjects: readonly string[];
  /** What the source declares itself; never rewritten. */
  readonly keywords: readonly string[];
}

export interface InferredKeywordInput {
  readonly label: string;
  /** The metadata field that supports it. */
  readonly field: string;
  /** Words of that field that show it. */
  readonly quote: string;
}
export interface InferenceItem {
  readonly ref: string;
  /** Empty: the agent abstains for this source. */
  readonly keywords: readonly InferredKeywordInput[];
}

export interface InferredProposal {
  readonly id: string;
  readonly origin: "agent";
  readonly label: string;
  readonly form: string;
  readonly ref: string;
  readonly field: InferenceField;
  readonly quote: string;
  readonly model: string;
  readonly proposedBy: string;
  readonly ts: string;
  readonly state: "pending" | "accepted" | "rejected";
  readonly decidedBy?: string;
  readonly decidedTs?: string;
}

type Event =
  | (Omit<InferredProposal, "state" | "decidedBy" | "decidedTs"> & { readonly type: "proposed" })
  | {
      readonly type: "decided";
      readonly id: string;
      readonly state: "accepted" | "rejected";
      readonly by: string;
      readonly ts: string;
    }
  /** The person undid the decision: the proposal waits again. */
  | { readonly type: "reopened"; readonly id: string; readonly by: string; readonly ts: string }
  /** The agent read these sources, whether it found a keyword for them or not. */
  | { readonly type: "read"; readonly refs: readonly string[]; readonly ts: string };

const pathOf = (root: string) => workspacePath(root, INFERRED_FILE);

function events(root: string): Event[] {
  const path = pathOf(root);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Event); // Corrupt storage must never read as empty.
}

function fold(all: readonly Event[]): InferredProposal[] {
  const proposals = new Map<string, InferredProposal>();
  for (const event of all) {
    if (event.type === "proposed") {
      const { type: _type, ...facts } = event;
      proposals.set(event.id, { ...facts, state: "pending" });
      continue;
    }
    if (event.type === "read") continue;
    const target = proposals.get(event.id);
    if (target !== undefined && event.type === "reopened") {
      const { decidedBy: _by, decidedTs: _ts, ...waiting } = target;
      proposals.set(event.id, { ...waiting, state: "pending" });
    } else if (target?.state === "pending" && event.type === "decided")
      proposals.set(event.id, {
        ...target,
        state: event.state,
        decidedBy: event.by,
        decidedTs: event.ts,
      });
  }
  return [...proposals.values()];
}

/** Every inferred-keyword proposal of the library with its state, oldest first. */
export const listInferredProposals = (root: string): InferredProposal[] => fold(events(root));

/** The sources the agent has read already, so that the next ones it is given are others. */
export const readForInference = (root: string): ReadonlySet<string> =>
  new Set(
    events(root).flatMap((event) =>
      event.type === "read" ? event.refs : event.type === "proposed" ? [event.ref] : [],
    ),
  );

const squash = (text: string) => text.toLowerCase().replace(/\s+/gu, " ").trim();

function fieldText(source: InferenceSource, field: InferenceField): string {
  if (field === "subjects") return source.subjects.join(" ; ");
  return source[field] ?? "";
}

export interface InferenceOutcome {
  readonly recorded: readonly {
    readonly id: string;
    readonly label: string;
    readonly ref: string;
  }[];
  readonly rejected: readonly {
    readonly ref: string;
    readonly label: string;
    readonly reason: string;
  }[];
  /** Sources for which the agent offered no keyword. */
  readonly abstained: readonly string[];
}

/** Record what the agent inferred. Grounded or refused; pending, never accepted. */
export async function proposeInferredKeywords(
  root: string,
  request: { readonly model: string; readonly items: readonly InferenceItem[] },
  sources: readonly InferenceSource[],
  now: () => Date,
): Promise<InferenceOutcome> {
  const model = request.model.trim();
  if (model === "") throw new Error("model: an agent proposal names its model");
  if (request.items.length > MAX_INFERENCE_BATCH)
    throw new Error(`items: at most ${MAX_INFERENCE_BATCH} sources at once`);
  const byRef = new Map(sources.map((source) => [source.qualifiedRef, source]));
  const log = events(root);
  const known = fold(log);
  let count = log.filter((event) => event.type === "proposed").length;
  const recorded: { id: string; label: string; ref: string }[] = [];
  const rejected: { ref: string; label: string; reason: string }[] = [];
  const abstained: string[] = [];
  mkdirSync(join(pathOf(root), ".."), { recursive: true });
  for (const item of request.items) {
    const source = byRef.get(item.ref);
    if (item.keywords.length === 0) {
      abstained.push(item.ref);
      continue;
    }
    for (const input of item.keywords.slice(0, MAX_KEYWORDS_PER_SOURCE)) {
      const refuse = (reason: string) =>
        rejected.push({ ref: item.ref, label: input.label, reason });
      const label = typeof input.label === "string" ? input.label.trim() : "";
      const form = normalizeKeyword(label);
      if (source === undefined) refuse("not a source of this library");
      else if (form === "" || label.length > 120) refuse("not a keyword");
      else if (!(INFERENCE_FIELDS as readonly string[]).includes(input.field))
        refuse(`field: expected one of ${INFERENCE_FIELDS.join(", ")}`);
      else if (typeof input.quote !== "string" || input.quote.trim() === "")
        refuse("a keyword cites the words that support it");
      else if (
        !squash(fieldText(source, input.field as InferenceField)).includes(squash(input.quote))
      )
        refuse(`the quote is not in the ${input.field} of this source`);
      else if (source.keywords.some((declared) => normalizeKeyword(declared) === form))
        refuse("the source declares this keyword itself");
      else if (known.some((p) => p.form === form && p.ref === item.ref))
        continue; // Already proposed, whatever was decided: a person is not asked twice.
      else {
        count += 1;
        const proposal: Event = {
          type: "proposed",
          id: `IK-${String(count).padStart(4, "0")}`,
          origin: "agent",
          label,
          form,
          ref: item.ref,
          field: input.field as InferenceField,
          quote: input.quote.trim(),
          model,
          proposedBy: `agent:${model}`,
          ts: now().toISOString(),
        };
        appendFileSync(pathOf(root), `${JSON.stringify(proposal)}\n`, { mode: 0o600 });
        known.push({ ...proposal, state: "pending" } as InferredProposal);
        recorded.push({ id: proposal.id, label, ref: item.ref });
      }
    }
  }
  const read = [...new Set(request.items.map(({ ref }) => ref))].filter((ref) => byRef.has(ref));
  if (read.length > 0) {
    const event: Event = { type: "read", refs: read, ts: now().toISOString() };
    appendFileSync(pathOf(root), `${JSON.stringify(event)}\n`, { mode: 0o600 });
  }
  return { recorded, rejected, abstained };
}

/** A person accepts or rejects every pending proposal of one keyword; accepting is what writes it. */
export async function decideInferredKeyword(
  root: string,
  input: {
    readonly normalForm: string;
    readonly decision: "accept" | "reject";
    readonly by: string;
    readonly ts: string;
  },
): Promise<{ readonly decided: readonly string[] }> {
  if (input.by.trim() === "")
    throw new Error("by: a decision needs the name of the person who makes it");
  const pending = listInferredProposals(root).filter(
    (p) => p.state === "pending" && p.form === input.normalForm,
  );
  const first = pending[0];
  if (first === undefined) throw new Error(`no pending proposal for "${input.normalForm}"`);
  if (input.decision === "accept")
    await recordInferredKeyword(root, {
      label: first.label,
      refs: pending.map((p) => p.ref),
      proposedBy: first.proposedBy,
      model: first.model,
      exposure: "title, abstract, venue and subjects",
      acceptedBy: input.by,
      ts: input.ts,
    });
  for (const proposal of pending)
    appendFileSync(
      pathOf(root),
      `${JSON.stringify({ type: "decided", id: proposal.id, state: input.decision === "accept" ? "accepted" : "rejected", by: input.by.trim(), ts: input.ts })}\n`,
      { mode: 0o600 },
    );
  return { decided: pending.map((p) => p.id) };
}

/** A person undoes their last decision on one keyword: its proposals wait again, and a keyword it wrote is withdrawn. */
export async function reopenInferredKeyword(
  root: string,
  input: { readonly normalForm: string; readonly by: string; readonly ts: string },
): Promise<{ readonly reopened: readonly string[] }> {
  if (input.by.trim() === "")
    throw new Error("by: a decision needs the name of the person who makes it");
  const decided = listInferredProposals(root).filter(
    (p) => p.state !== "pending" && p.form === input.normalForm,
  );
  // One decision takes every pending proposal of the keyword, with one time.
  const last = decided.reduce(
    (top, p) => ((p.decidedTs ?? "") > top ? (p.decidedTs ?? "") : top),
    "",
  );
  const undone = decided.filter((p) => p.decidedTs === last);
  if (undone.length === 0) throw new Error(`no decided proposal for "${input.normalForm}"`);
  if (undone.some((p) => p.state === "accepted"))
    await withdrawKeyword(root, { form: input.normalForm, by: input.by, ts: input.ts });
  for (const { id } of undone)
    appendFileSync(
      pathOf(root),
      `${JSON.stringify({ type: "reopened", id, by: input.by.trim(), ts: input.ts })}\n`,
      { mode: 0o600 },
    );
  return { reopened: undone.map((p) => p.id) };
}

/** The metadata of the sources of one library of this workspace. */
export function readInferenceSources(workspace: string, libraryRoot: string): InferenceSource[] {
  const root = workspacePath(workspace, libraryRoot);
  assertLedgerTree(workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const id = readLibraryManifest(root)?.id;
  if (id === undefined) throw new Error("an existing library is required");
  const catalog = LibraryCatalog.open(root);
  return sourceViews(catalog, id).map((view) => {
    const versions = catalog.versionsOf(view.sourceId);
    const abstract = versions.find((v) => v.abstract !== undefined)?.abstract;
    const subjects = [
      ...new Set(
        catalog.state.descriptors
          .filter((d) => d.sourceId === view.sourceId)
          .flatMap((d) => [...(d.fields.subjects ?? []), ...(d.fields.fieldsOfStudy ?? [])]),
      ),
    ].sort();
    return {
      qualifiedRef: view.qualifiedRef,
      title: view.title,
      ...(abstract === undefined ? {} : { abstract }),
      ...(view.venue === undefined ? {} : { venue: view.venue }),
      subjects,
      keywords: view.keywords,
    };
  });
}

/** The agent's tool: propose inferred keywords in one library of the session's project. */
export async function inferKeywordsInLibrary(
  request: {
    readonly workspace: string;
    readonly libraryRoot: string;
    readonly items: readonly InferenceItem[];
  },
  context: { readonly model?: string; readonly now?: () => Date },
): Promise<InferenceOutcome> {
  if (context.model === undefined || context.model.trim() === "")
    throw new Error("model: this session does not know which model is working");
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLibraryWritable(request.workspace, root);
  return await proposeInferredKeywords(
    root,
    { model: context.model, items: request.items },
    readInferenceSources(request.workspace, request.libraryRoot),
    context.now ?? (() => new Date()),
  );
}
