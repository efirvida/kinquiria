/**
 * New themes an agent proposes for a library's taxonomy (spec L79, ADR-0040).
 *
 * The agent is shown the library's keywords, a sample of its titles and abstracts and the themes
 * it already has, and proposes themes that are not there yet. Each proposal names the keywords it
 * includes (every one must exist in the library) and cites the words of a source that show it (a
 * quote that is not in the cited field is refused). A proposal is a pending line in the library's
 * append-only `vocabulary/theme-proposals.jsonl`: no theme is saved by the agent. A person saves
 * the theme (`taxonomy.theme.save`), and only then is the proposal `accepted`; a rejected proposal
 * is not proposed again. An empty proposal list is an abstention, and an answer.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import {
  INFERENCE_FIELDS,
  type InferenceField,
  type InferenceSource,
  readInferenceSources,
} from "./keyword-inference.js";
import { workspacePath } from "./pdf.js";
import { assertLibraryWritable } from "./project-libraries.js";
import { currentThemes } from "./vocabulary-taxonomy.js";

export const THEME_PROPOSALS_FILE = "vocabulary/theme-proposals.jsonl";
/** Proposals one call may record, evidence one proposal may cite, keywords one theme may list. */
export const MAX_THEME_PROPOSALS = 8;
const MAX_EVIDENCE = 6;
const MAX_FORMS = 40;

export interface ThemeEvidenceInput {
  readonly ref: string;
  readonly field: string;
  readonly quote: string;
}
export interface ThemeProposalInput {
  readonly name: string;
  readonly parentThemeId?: string | null;
  readonly definition: string;
  /** Keywords of the library the theme includes. */
  readonly includes: readonly string[];
  readonly excludes?: readonly string[];
  readonly rationale: string;
  readonly evidence: readonly ThemeEvidenceInput[];
}

export interface ThemeEvidence {
  readonly ref: string;
  readonly field: InferenceField;
  readonly quote: string;
}
export interface ThemeProposal {
  readonly id: string;
  readonly origin: "agent";
  readonly name: string;
  /** The name, normalised: what duplicates are judged on. */
  readonly nameForm: string;
  readonly parentThemeId?: string;
  readonly definition: string;
  /** Keyword normal forms. */
  readonly includes: readonly string[];
  readonly excludes: readonly string[];
  readonly rationale: string;
  readonly evidence: readonly ThemeEvidence[];
  readonly model: string;
  readonly proposedBy: string;
  readonly ts: string;
  readonly state: "pending" | "accepted" | "rejected";
  readonly decidedBy?: string;
  readonly decidedTs?: string;
  /** The theme a person saved from it. */
  readonly themeId?: string;
}

type Event =
  | (Omit<ThemeProposal, "state" | "decidedBy" | "decidedTs" | "themeId"> & {
      readonly type: "proposed";
    })
  | {
      readonly type: "decided";
      readonly id: string;
      readonly state: "accepted" | "rejected";
      /** The theme a person saved from it. */
      readonly themeId?: string;
      readonly by: string;
      readonly ts: string;
    }
  /** The person undid the decision: the proposal waits again. */
  | { readonly type: "reopened"; readonly id: string; readonly by: string; readonly ts: string };

const pathOf = (root: string) => workspacePath(root, THEME_PROPOSALS_FILE);

function events(root: string): Event[] {
  const path = pathOf(root);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Event); // Corrupt storage must never read as empty.
}

function fold(all: readonly Event[]): ThemeProposal[] {
  const proposals = new Map<string, ThemeProposal>();
  for (const event of all) {
    if (event.type === "proposed") {
      const { type: _type, ...facts } = event;
      proposals.set(event.id, { ...facts, state: "pending" });
      continue;
    }
    const target = proposals.get(event.id);
    if (target !== undefined && event.type === "reopened") {
      const { decidedBy: _by, decidedTs: _ts, themeId: _theme, ...waiting } = target;
      proposals.set(event.id, { ...waiting, state: "pending" });
    } else if (target?.state === "pending" && event.type === "decided")
      proposals.set(event.id, {
        ...target,
        state: event.state,
        decidedBy: event.by,
        decidedTs: event.ts,
        ...(event.themeId === undefined ? {} : { themeId: event.themeId }),
      });
  }
  return [...proposals.values()];
}

/** Every theme proposal of the library with its state, oldest first. */
export const listThemeProposals = (root: string): ThemeProposal[] => fold(events(root));

const squash = (text: string) => text.toLowerCase().replace(/\s+/gu, " ").trim();

function fieldText(source: InferenceSource, field: InferenceField): string {
  if (field === "subjects") return source.subjects.join(" ; ");
  return source[field] ?? "";
}

export interface ThemeProposalOutcome {
  readonly recorded: readonly { readonly id: string; readonly name: string }[];
  readonly rejected: readonly { readonly name: string; readonly reason: string }[];
  /** The agent offered no theme: an answer, not a failure. */
  readonly abstained: boolean;
}

/** Record what the agent proposed. Grounded or refused; pending, never saved as a theme. */
export async function proposeThemes(
  root: string,
  request: { readonly model: string; readonly proposals: readonly ThemeProposalInput[] },
  sources: readonly InferenceSource[],
  now: () => Date,
): Promise<ThemeProposalOutcome> {
  const model = request.model.trim();
  if (model === "") throw new Error("model: an agent proposal names its model");
  if (request.proposals.length > MAX_THEME_PROPOSALS)
    throw new Error(`proposals: at most ${MAX_THEME_PROPOSALS} at once`);
  if (request.proposals.length === 0) return { recorded: [], rejected: [], abstained: true };
  const byRef = new Map(sources.map((source) => [source.qualifiedRef, source]));
  const keywords = new Set(
    sources.flatMap((source) => source.keywords.map((label) => normalizeKeyword(label))),
  );
  const themes = currentThemes(root);
  const log = events(root);
  const known = fold(log);
  const taken = new Set([
    ...themes.flatMap((theme) => [normalizeKeyword(theme.label), normalizeKeyword(theme.id)]),
    ...known.filter((p) => p.state !== "accepted").map((p) => p.nameForm),
  ]);
  let count = log.filter((event) => event.type === "proposed").length;
  const recorded: { id: string; name: string }[] = [];
  const rejected: { name: string; reason: string }[] = [];
  mkdirSync(join(pathOf(root), ".."), { recursive: true });
  for (const input of request.proposals) {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const refuse = (reason: string) => rejected.push({ name, reason });
    const nameForm = normalizeKeyword(name);
    const forms = (list: readonly string[] | undefined) => [
      ...new Set((list ?? []).map((entry) => normalizeKeyword(String(entry)))),
    ];
    const includes = forms(input.includes);
    const excludes = forms(input.excludes);
    const absent = [...includes, ...excludes].find((form) => form === "" || !keywords.has(form));
    const parent = input.parentThemeId ?? undefined;
    const evidence = Array.isArray(input.evidence) ? input.evidence : [];
    const ungrounded = evidence
      .map((item) => {
        const source = byRef.get(item?.ref);
        if (source === undefined) return `${item?.ref}: not a source of this library`;
        if (!(INFERENCE_FIELDS as readonly string[]).includes(item.field))
          return `field: expected one of ${INFERENCE_FIELDS.join(", ")}`;
        if (typeof item.quote !== "string" || item.quote.trim() === "")
          return "evidence cites the words that support it";
        return squash(fieldText(source, item.field as InferenceField)).includes(squash(item.quote))
          ? undefined
          : `the quote is not in the ${item.field} of ${item.ref}`;
      })
      .find((reason) => reason !== undefined);
    if (nameForm === "" || name.length > 120) refuse("name: a theme needs a name");
    else if (taken.has(nameForm)) refuse("a theme or a proposal with this name exists already");
    else if (typeof input.definition !== "string" || input.definition.trim() === "")
      refuse("definition: a theme says what it covers");
    else if (typeof input.rationale !== "string" || input.rationale.trim() === "")
      refuse("rationale: a proposal says why");
    else if (includes.length === 0 || includes.length > MAX_FORMS)
      refuse(`includes: one to ${MAX_FORMS} keywords of this library`);
    else if (excludes.length > MAX_FORMS) refuse(`excludes: at most ${MAX_FORMS} keywords`);
    else if (absent !== undefined) refuse(`“${absent}” is not a keyword of this library`);
    else if (parent !== undefined && !themes.some((t) => !t.reserved && t.id === parent))
      refuse(`parentThemeId: ${parent} is not a theme`);
    else if (evidence.length === 0 || evidence.length > MAX_EVIDENCE)
      refuse(`evidence: one to ${MAX_EVIDENCE} quotes of sources`);
    else if (ungrounded !== undefined) refuse(ungrounded);
    else {
      count += 1;
      const proposal: Event = {
        type: "proposed",
        id: `TP-${String(count).padStart(4, "0")}`,
        origin: "agent",
        name,
        nameForm,
        ...(parent === undefined ? {} : { parentThemeId: parent }),
        definition: input.definition.trim(),
        includes,
        excludes,
        rationale: input.rationale.trim(),
        evidence: evidence.map((item) => ({
          ref: item.ref,
          field: item.field as InferenceField,
          quote: item.quote.trim(),
        })),
        model,
        proposedBy: `agent:${model}`,
        ts: now().toISOString(),
      };
      appendFileSync(pathOf(root), `${JSON.stringify(proposal)}\n`, { mode: 0o600 });
      taken.add(nameForm);
      recorded.push({ id: proposal.id, name });
    }
  }
  return { recorded, rejected, abstained: false };
}

/**
 * A person decides one pending proposal. `accepted` is logged after the theme was saved (the
 * caller saves first, so a failed save leaves the proposal pending); `rejected` keeps its name taken.
 */
export function decideThemeProposal(
  root: string,
  input: {
    readonly id: string;
    readonly decision: "accepted" | "rejected";
    readonly themeId?: string;
    readonly by: string;
    readonly ts: string;
  },
): void {
  if (input.by.trim() === "")
    throw new Error("by: a decision needs the name of the person who makes it");
  const target = listThemeProposals(root).find((p) => p.id === input.id);
  if (target === undefined) throw new Error(`no theme proposal ${input.id}`);
  if (target.state !== "pending")
    throw new Error(`theme proposal ${input.id} was ${target.state} already`);
  appendFileSync(
    pathOf(root),
    `${JSON.stringify({ type: "decided", id: input.id, state: input.decision, ...(input.themeId === undefined ? {} : { themeId: input.themeId }), by: input.by.trim(), ts: input.ts })}\n`,
    { mode: 0o600 },
  );
}

/** A person undoes a decision: the proposal waits again. A theme saved from it is not touched here. */
export function reopenThemeProposal(
  root: string,
  input: { readonly id: string; readonly by: string; readonly ts: string },
): void {
  if (input.by.trim() === "")
    throw new Error("by: a decision needs the name of the person who makes it");
  const target = listThemeProposals(root).find((p) => p.id === input.id);
  if (target === undefined) throw new Error(`no theme proposal ${input.id}`);
  if (target.state === "pending") throw new Error(`theme proposal ${input.id} is pending already`);
  appendFileSync(
    pathOf(root),
    `${JSON.stringify({ type: "reopened", id: input.id, by: input.by.trim(), ts: input.ts })}\n`,
    { mode: 0o600 },
  );
}

/** The agent's tool: propose new themes in one library of the session's project. */
export async function proposeThemesInLibrary(
  request: {
    readonly workspace: string;
    readonly libraryRoot: string;
    readonly proposals: readonly ThemeProposalInput[];
  },
  context: { readonly model?: string; readonly now?: () => Date },
): Promise<ThemeProposalOutcome> {
  if (context.model === undefined || context.model.trim() === "")
    throw new Error("model: this session does not know which model is working");
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLibraryWritable(request.workspace, root);
  return await proposeThemes(
    root,
    { model: context.model, proposals: request.proposals },
    readInferenceSources(request.workspace, request.libraryRoot),
    context.now ?? (() => new Date()),
  );
}
