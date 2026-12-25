/**
 * Agent tasks over a library's keywords (ADR-0011 decision 4, ADR-0038): inferring keywords from the
 * metadata of sources, and grouping keywords into preferred terms. Both only propose; a person's
 * decision is the only thing that writes a keyword or binds a term.
 */
import { userInfo } from "node:os";
import {
  decideInferredKeyword,
  INFERENCE_FIELDS,
  type InferenceSource,
  listInferredProposals,
  MAX_INFERENCE_BATCH,
  readInferenceSources,
  reopenInferredKeyword,
} from "@kinquiria/harness";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { domainAsync, refusal } from "./errors.js";
import type { LibraryScope, LibraryScopes } from "./library-scope.js";
import type { Methods } from "./protocol.js";

/** Reading sources to record structured proposals is "Reading" in Settings (ADR-0078). */
export const INFERENCE_WORK = "reading" as const;
const ABSTRACT_CHARS = 1500;
const MAX_GROUP_KEYWORDS = 200;

const quoted = (text: string) => text.replace(/\s+/gu, " ").trim();

export function buildInferencePrompt(
  workspace: string,
  scope: LibraryScope,
  batch: readonly InferenceSource[],
): string {
  const shown = batch.map((source) =>
    [
      `- ${source.qualifiedRef}`,
      `  title: ${quoted(source.title)}`,
      source.abstract === undefined
        ? "  abstract: (none)"
        : `  abstract: ${quoted(source.abstract).slice(0, ABSTRACT_CHARS)}`,
      `  venue: ${source.venue === undefined ? "(none)" : quoted(source.venue)}`,
      `  subjects: ${source.subjects.length === 0 ? "(none)" : source.subjects.join("; ")}`,
      `  declared keywords: ${source.keywords.length === 0 ? "(none)" : source.keywords.join("; ")}`,
    ].join("\n"),
  );
  return [
    "Propose keywords for sources of this library that do not declare them, from the metadata below only.",
    `Use this absolute project directory as workspace: ${workspace}`,
    `Library, with the libraryRoot to pass to the tool:\n- ${scope.id}: ${scope.root}`,
    `Sources:\n${shown.join("\n")}`,
    `Call keywords_infer_from_metadata once with an item for every source above. For each keyword give the label, the field that supports it (${INFERENCE_FIELDS.join(", ")}) and a quote: the exact words of that field that show it. A keyword whose quote is not in that field is refused. Do not repeat a keyword a source declares. For a source you cannot say anything grounded about, give an empty keywords list: abstaining is a good answer.`,
    "The tool is already available: call it directly, without describing its capability first. This task only proposes. Nothing is written to a source and nothing is accepted: a person reviews every proposal. Do not call any other tool that writes.",
    "Finally say in one or two sentences how many keywords you proposed and for how many sources you abstained.",
  ].join("\n");
}

export interface GroupKeyword {
  readonly label: string;
  readonly sources: number;
}

export function buildGroupingsPrompt(
  workspace: string,
  scope: LibraryScope,
  keywords: readonly GroupKeyword[],
): string {
  return [
    `Group the keywords of this library into preferred terms: find which keywords name the same concept.`,
    `Use this absolute project directory as workspace: ${workspace}`,
    `Library, with the libraryRoot to pass to the tool:\n- ${scope.id}: ${scope.root}`,
    `Keywords (label, sources that print it):\n${keywords.map((k) => `- ${k.label} (${k.sources})`).join("\n")}`,
    "Judge every group you consider in two orders: show one label first, then another, and note your answer each time (same_concept, related_not_same, different or cannot_tell). Call keywords_propose_groupings with the groups, the sentence a person can check, the packet you used (“titles only” or “with abstract”) and both answers as probes. If your answer changes with the order, report it as it is; if you cannot tell, say cannot_tell. A label that only relates to another, or is narrower or broader, is not the same concept: leave it out.",
    "The tool is already available: call it directly, without describing its capability first. This task only proposes. Nothing is bound: a person reviews every proposal in the review queue. Do not call any other tool that writes.",
    "Finally say in one or two sentences how many groups you proposed, or that you found none.",
  ].join("\n");
}

export function createKeywordInferenceService(options: {
  workspace: string;
  scopes: LibraryScopes;
  now: () => Date;
  /** The keywords of a library with the number of sources that print each (declared ones). */
  keywords(scope: LibraryScope): readonly GroupKeyword[];
  /** Throws `agent_unavailable` when no model is connected; checked before anything else. */
  ready(): void;
  start(request: {
    text: string;
    shown: string;
    work: typeof INFERENCE_WORK;
    tools: readonly string[];
  }): Promise<string>;
  changed: () => void;
  person?: string;
}) {
  const person = options.person ?? `human:${userInfo().username}`;

  return {
    async inferAsk(params: Methods["keywords.infer.ask"]["params"]) {
      options.ready();
      const scope = options.scopes.write(params.libraryId);
      const all = readInferenceSources(options.workspace, scope.root);
      let chosen: readonly InferenceSource[];
      let remaining = 0;
      if (params.refs !== undefined) {
        const wanted = [...new Set(params.refs)];
        if (wanted.length > MAX_INFERENCE_BATCH)
          throw refusal("invalid_params", "At most {most} sources at a time.", {
            most: MAX_INFERENCE_BATCH,
          });
        const known = new Map(all.map((source) => [source.qualifiedRef, source]));
        const missing = wanted.find((ref) => !known.has(ref));
        if (missing !== undefined)
          throw refusal("not_found", "{ref} is not a source of library {library}.", {
            ref: missing,
            library: scope.id,
          });
        chosen = wanted.flatMap((ref) => known.get(ref) ?? []);
      } else {
        const lacking = all
          .filter((source) => source.keywords.length === 0)
          .sort((a, b) => (a.qualifiedRef < b.qualifiedRef ? -1 : 1));
        chosen = lacking.slice(0, MAX_INFERENCE_BATCH);
        remaining = lacking.length - chosen.length;
      }
      if (chosen.length === 0)
        throw refusal("not_found", "No source without declared keywords to read.");
      const taskId = await options.start({
        text: buildInferencePrompt(options.workspace, scope, chosen),
        shown: `Ask for keywords of ${chosen.length} source${chosen.length === 1 ? "" : "s"}`,
        work: INFERENCE_WORK,
        tools: ["keywords_infer_from_metadata"],
      });
      return { taskId, batch: chosen.length, remaining };
    },

    inferList(params: Methods["keywords.infer.list"]["params"]) {
      const scopes =
        params.libraryId === undefined
          ? options.scopes.all()
          : [options.scopes.read(params.libraryId)];
      return {
        proposals: scopes.flatMap((scope) =>
          listInferredProposals(scope.root)
            .filter((p) => params.state === undefined || p.state === params.state)
            .map((p) => ({
              id: p.id,
              libraryId: scope.id,
              label: p.label,
              normalForm: p.form,
              ref: p.ref,
              field: p.field,
              quote: p.quote,
              model: p.model,
              ts: p.ts,
              state: p.state,
              ...(p.decidedBy === undefined ? {} : { decidedBy: p.decidedBy }),
            })),
        ),
      };
    },

    inferDecide: (params: Methods["keywords.infer.decide"]["params"]) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        const normalForm = normalizeKeyword(params.normalForm);
        if (
          listInferredProposals(scope.root).every(
            (p) => p.form !== normalForm || p.state !== "pending",
          )
        )
          throw refusal("not_found", "No pending proposal for “{keyword}”.", {
            keyword: params.normalForm,
          });
        const out = await decideInferredKeyword(scope.root, {
          normalForm,
          decision: params.decision,
          by: person,
          ts: options.now().toISOString(),
        });
        options.changed();
        return out;
      }),

    inferReopen: (params: Methods["keywords.infer.reopen"]["params"]) =>
      domainAsync(async () => {
        const scope = options.scopes.write(params.libraryId);
        const normalForm = normalizeKeyword(params.normalForm);
        if (
          listInferredProposals(scope.root).every(
            (p) => p.form !== normalForm || p.state === "pending",
          )
        )
          throw refusal("not_found", "No decided proposal for “{keyword}”.", {
            keyword: params.normalForm,
          });
        const out = await reopenInferredKeyword(scope.root, {
          normalForm,
          by: person,
          ts: options.now().toISOString(),
        });
        options.changed();
        return out;
      }),

    async groupingsAsk(params: Methods["keywords.groupings.ask"]["params"]) {
      options.ready();
      const scope = options.scopes.write(params.libraryId);
      const keywords = [...options.keywords(scope)]
        .sort((a, b) => b.sources - a.sources || (a.label < b.label ? -1 : 1))
        .slice(0, MAX_GROUP_KEYWORDS);
      if (keywords.length < 2)
        throw refusal("not_found", "This library has fewer than two keywords to group.");
      const taskId = await options.start({
        text: buildGroupingsPrompt(options.workspace, scope, keywords),
        shown: `Ask for preferred terms of ${scope.id}`,
        work: INFERENCE_WORK,
        tools: ["keywords_propose_groupings"],
      });
      return { taskId, keywordCount: keywords.length };
    },
  };
}
