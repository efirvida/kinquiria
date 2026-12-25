/**
 * "Ask the agent for variants" (ADR-0011 decision 4, ADR-0013 decisions 4 and 20): a background agent
 * task that looks for labels of one library that are the same concept as a keyword and proposes each
 * to the review queue. The task only proposes; a person's acceptance is the only thing that binds.
 */
import { listConcepts } from "@kinquiria/harness";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { MethodError } from "./errors.js";
import type { LibraryScope, LibraryScopes } from "./library-scope.js";
import type { Methods } from "./protocol.js";

const PAGE = 500;
const MAX_SOURCES = 50_000;
const SAMPLE_REFS = 8;
const MAX_PROPOSALS = 10;

/**
 * The kind of work this task is routed as in Settings › Models (ADR-0013 decision 21): reading sources
 * to record structured proposals is "Reading". The owner chooses its model there; nothing is pinned here.
 */
export const VARIANTS_WORK = "reading" as const;

type Sources = (
  params: Methods["library.sources"]["params"],
) => Methods["library.sources"]["result"];

export interface VariantsTarget {
  readonly normalForm: string;
  /** The labels sources print for it, most used first. */
  readonly labels: readonly string[];
  /** Qualified refs of sources that print it, to start reading from. */
  readonly sampleRefs: readonly string[];
  readonly sourceCount: number;
  /** Other forms of the preferred term this form already belongs to. */
  readonly boundTo?: { readonly label: string; readonly forms: readonly string[] };
  readonly libraries: readonly { readonly id: string; readonly root: string }[];
}

/** The instruction for the task: bounded, grounded in the library, proposing only. */
export function buildVariantsPrompt(workspace: string, target: VariantsTarget): string {
  const printed = target.labels.map((label) => `“${label}”`).join(", ");
  return [
    `Find labels in this project's libraries that name the same concept as the keyword ${printed} (normal form “${target.normalForm}”, printed by ${target.sourceCount} sources).`,
    `Use this absolute project directory as workspace: ${workspace}`,
    `Libraries in scope, each with the libraryRoot to pass to the tool:\n${target.libraries.map((library) => `- ${library.id}: ${library.root}`).join("\n")}`,
    target.boundTo === undefined
      ? "This keyword is not part of a preferred term yet."
      : `This keyword already belongs to the preferred term “${target.boundTo.label}” (forms: ${target.boundTo.forms.join(", ")}). Look for other labels, not for these.`,
    `Sources to start reading from: ${target.sampleRefs.join(", ")}.`,
    "Read the titles of those sources and, where the library holds them, their abstracts (library_retrieve flags a source that has only an abstract). Candidate labels must be keywords that sources of the library print: library_keyword_groups lists them. These tools and keywords_propose_variants are already available: call them directly, without describing a capability first.",
    `For each label that you find to be the same concept, call keywords_propose_variants once with the labels as printed (including the keyword above), one sentence of evidence that a person can check, the packet you read (“titles only” or “with abstract”) and the refs of the sources that show it. Propose at most ${MAX_PROPOSALS}. A label that only relates to the keyword, or is narrower or broader, is not the same concept: leave it out.`,
    "This task only proposes. Nothing is bound or changed by it: a person reviews every proposal in the review queue. Do not call any other tool that writes.",
    "Finally say in one or two sentences how many proposals you recorded, or that you found none.",
  ].join("\n");
}

export function createKeywordVariantsService(options: {
  workspace: string;
  sources: Sources;
  /** The library the task works in and proposes to (ADR-0038): it is written, so a read-only one is refused. */
  scopes: LibraryScopes;
  /** Throws `agent_unavailable` when no model is connected; checked before anything else (ADR-0013 decision 20). */
  ready(): void;
  /** Starts the task: a session on the route of that work with this instruction; returns its id. */
  start(request: {
    text: string;
    shown: string;
    work: typeof VARIANTS_WORK;
    tools: readonly string[];
  }): Promise<string>;
}) {
  function target(
    params: Methods["keywords.variants.ask"]["params"],
    scope: LibraryScope,
  ): VariantsTarget {
    const form = normalizeKeyword(params.normalForm);
    if (form === "") throw new MethodError("invalid_params", "That is not a keyword.");
    const labels = new Map<string, number>();
    const refs = new Set<string>();
    let offset = 0;
    for (;;) {
      const page = options.sources({
        libraryId: scope.id,
        includeKeywords: true,
        offset,
        limit: PAGE,
      });
      for (const row of page.rows) {
        const printed = (row.keywords ?? []).filter((label) => normalizeKeyword(label) === form);
        if (printed.length === 0) continue;
        refs.add(row.qualifiedRef);
        for (const label of new Set(printed)) labels.set(label, (labels.get(label) ?? 0) + 1);
      }
      offset += page.rows.length;
      if (page.rows.length === 0 || offset >= page.total) break;
      if (offset >= MAX_SOURCES)
        throw new MethodError(
          "rejected",
          "This library has more sources than can be read at once.",
        );
    }
    if (refs.size === 0)
      throw new MethodError("not_found", "No source in this library prints that keyword.");
    const concept = listConcepts(scope.root).find((c) => c.forms.includes(form));
    return {
      normalForm: form,
      labels: [...labels].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([l]) => l),
      sampleRefs: [...refs].sort().slice(0, SAMPLE_REFS),
      sourceCount: refs.size,
      ...(concept === undefined
        ? {}
        : { boundTo: { label: concept.preferredLabel, forms: concept.forms } }),
      libraries: [scope],
    };
  }

  return {
    async ask(params: Methods["keywords.variants.ask"]["params"]) {
      options.ready();
      const found = target(params, options.scopes.write(params.libraryId));
      const taskId = await options.start({
        text: buildVariantsPrompt(options.workspace, found),
        shown: `Ask for variants of “${found.labels[0] ?? found.normalForm}”`,
        work: VARIANTS_WORK,
        tools: ["library_keyword_groups", "library_retrieve", "keywords_propose_variants"],
      });
      return { taskId };
    },
  };
}
