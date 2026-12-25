/**
 * Agent task over a library's taxonomy (spec L79, ADR-0040): proposing new themes. It only proposes;
 * a person's `taxonomy.theme.save` is the only thing that creates a theme, and rejecting is logged.
 */
import { userInfo } from "node:os";
import {
  currentThemes,
  decideThemeProposal,
  INFERENCE_FIELDS,
  type InferenceSource,
  listThemeProposals,
  MAX_INFERENCE_BATCH,
  MAX_THEME_PROPOSALS,
  readInferenceSources,
  readTaxonomy,
  reopenThemeProposal,
} from "@kinquiria/harness";
import { domain, refusal } from "./errors.js";
import { type GroupKeyword, INFERENCE_WORK } from "./keyword-inference.js";
import type { LibraryScope, LibraryScopes } from "./library-scope.js";
import type { Methods } from "./protocol.js";

const ABSTRACT_CHARS = 600;
const MAX_THEME_KEYWORDS = 200;

const quoted = (text: string) => text.replace(/\s+/gu, " ").trim();

export function buildThemesPrompt(
  workspace: string,
  scope: LibraryScope,
  keywords: readonly GroupKeyword[],
  sample: readonly InferenceSource[],
  themes: readonly { id: string; label: string; parentId?: string; includes: readonly string[] }[],
): string {
  const shown = sample.map((source) =>
    [
      `- ${source.qualifiedRef}`,
      `  title: ${quoted(source.title)}`,
      source.abstract === undefined
        ? "  abstract: (none)"
        : `  abstract: ${quoted(source.abstract).slice(0, ABSTRACT_CHARS)}`,
      `  venue: ${source.venue === undefined ? "(none)" : quoted(source.venue)}`,
      `  subjects: ${source.subjects.length === 0 ? "(none)" : source.subjects.join("; ")}`,
    ].join("\n"),
  );
  const have = themes.map(
    (theme) =>
      `- ${theme.id}: ${theme.label}${theme.parentId === undefined ? "" : ` (under ${theme.parentId})`}; includes: ${theme.includes.length === 0 ? "(none)" : theme.includes.join("; ")}`,
  );
  return [
    "Propose new themes for the taxonomy of this library: groups of its keywords that name a topic the current themes do not cover.",
    `Use this absolute project directory as workspace: ${workspace}`,
    `Library, with the libraryRoot to pass to the tool:\n- ${scope.id}: ${scope.root}`,
    `Keywords (label, sources that print it):\n${keywords.map((k) => `- ${k.label} (${k.sources})`).join("\n")}`,
    `Current themes (do not propose these again):\n${have.length === 0 ? "(none yet)" : have.join("\n")}`,
    `Sources, a sample:\n${shown.join("\n")}`,
    `Call taxonomy_propose_themes once with at most ${MAX_THEME_PROPOSALS} proposals. For each give the name, the parentThemeId of a current theme when it nests under one (otherwise leave it out), a definition, the keywords it includes (labels exactly as listed above), a rationale, and evidence: for one to three sources above, the ref, the field (${INFERENCE_FIELDS.join(", ")}) and a quote, the exact words of that field that show it. A proposal whose include is not a listed keyword, whose quote is not in that field, or whose name a theme or proposal already has is refused. If no new theme is grounded, call it with an empty list: abstaining is a good answer.`,
    "The tool is already available: call it directly, without describing its capability first. This task only proposes. No theme is saved: a person reviews every proposal. Do not call any other tool that writes.",
    "Finally say in one or two sentences how many themes you proposed, or that you found none.",
  ].join("\n");
}

export function createThemeProposalsService(options: {
  workspace: string;
  scopes: LibraryScopes;
  now: () => Date;
  /** The keywords of a library with the number of sources that print each. */
  keywords(scope: LibraryScope): readonly GroupKeyword[];
  /** Throws `agent_unavailable` when no model is connected; checked before anything else. */
  ready(): void;
  start(request: {
    text: string;
    shown: string;
    work: typeof INFERENCE_WORK;
    tools: readonly string[];
  }): Promise<string>;
  /** The proposals of a library changed. */
  changed: () => void;
  person?: string;
}) {
  const person = options.person ?? `human:${userInfo().username}`;

  return {
    async ask(params: Methods["taxonomy.themes.ask"]["params"]) {
      options.ready();
      const scope = options.scopes.write(params.libraryId);
      const all = readInferenceSources(options.workspace, scope.root);
      let sample: readonly InferenceSource[];
      if (params.sourceRefs !== undefined) {
        const wanted = [...new Set(params.sourceRefs)];
        if (wanted.length > MAX_INFERENCE_BATCH)
          throw refusal("invalid_params", "At most {max} sources at a time.", {
            max: MAX_INFERENCE_BATCH,
          });
        const known = new Map(all.map((source) => [source.qualifiedRef, source]));
        const missing = wanted.find((ref) => !known.has(ref));
        if (missing !== undefined)
          throw refusal("not_found", "{ref} is not a source of library {id}.", {
            ref: missing,
            id: scope.id,
          });
        sample = wanted.flatMap((ref) => known.get(ref) ?? []);
      } else {
        const sorted = params.withoutTheme
          ? new Set(readTaxonomy(scope.root).assignments.map((assignment) => assignment.ref))
          : new Set<string>();
        // Sources with an abstract tell the agent most; the sample is the same on every ask.
        sample = all
          .filter((source) => !sorted.has(source.qualifiedRef))
          .sort(
            (a, b) =>
              Number(b.abstract !== undefined) - Number(a.abstract !== undefined) ||
              (a.qualifiedRef < b.qualifiedRef ? -1 : 1),
          )
          .slice(0, MAX_INFERENCE_BATCH);
      }
      if (sample.length === 0)
        throw refusal("not_found", "Every reference of this library has a theme.");
      const keywords = [...options.keywords(scope)]
        .sort((a, b) => b.sources - a.sources || (a.label < b.label ? -1 : 1))
        .slice(0, MAX_THEME_KEYWORDS);
      if (keywords.length === 0)
        throw refusal("not_found", "This library has no keywords to build themes from.");
      const themes = currentThemes(scope.root).filter((theme) => !theme.reserved);
      const taskId = await options.start({
        text: buildThemesPrompt(options.workspace, scope, keywords, sample, themes),
        shown: `Ask for themes of ${scope.id}`,
        work: INFERENCE_WORK,
        tools: ["taxonomy_propose_themes"],
      });
      return { taskId, keywordCount: keywords.length, sampleCount: sample.length };
    },

    list(params: Methods["taxonomy.themes.list"]["params"]) {
      const scopes =
        params.libraryId === undefined
          ? options.scopes.all()
          : [options.scopes.read(params.libraryId)];
      return {
        proposals: scopes.flatMap((scope) =>
          listThemeProposals(scope.root)
            .filter((p) => params.state === undefined || p.state === params.state)
            .map((p) => ({
              id: p.id,
              libraryId: scope.id,
              name: p.name,
              ...(p.parentThemeId === undefined ? {} : { parentThemeId: p.parentThemeId }),
              definition: p.definition,
              includes: [...p.includes],
              ...(p.excludes.length === 0 ? {} : { excludes: [...p.excludes] }),
              rationale: p.rationale,
              evidence: p.evidence.map((e) => ({ ref: e.ref, field: e.field, quote: e.quote })),
              model: p.model,
              ts: p.ts,
              state: p.state,
              ...(p.decidedBy === undefined ? {} : { decidedBy: p.decidedBy }),
              ...(p.decidedTs === undefined ? {} : { decidedTs: p.decidedTs }),
              ...(p.themeId === undefined ? {} : { themeId: p.themeId }),
            })),
        ),
      };
    },

    reject: (params: Methods["taxonomy.themes.reject"]["params"]) =>
      domain(() => {
        const scope = options.scopes.write(params.libraryId);
        if (
          !listThemeProposals(scope.root).some((p) => p.id === params.id && p.state === "pending")
        )
          throw refusal("not_found", "No pending theme proposal {id}.", { id: params.id });
        decideThemeProposal(scope.root, {
          id: params.id,
          decision: "rejected",
          by: person,
          ts: options.now().toISOString(),
        });
        options.changed();
        return {};
      }),

    reopen: (params: Methods["taxonomy.themes.reopen"]["params"]) =>
      domain(() => {
        const scope = options.scopes.write(params.libraryId);
        if (
          !listThemeProposals(scope.root).some((p) => p.id === params.id && p.state !== "pending")
        )
          throw refusal("not_found", "No decided theme proposal {id}.", { id: params.id });
        reopenThemeProposal(scope.root, {
          id: params.id,
          by: person,
          ts: options.now().toISOString(),
        });
        options.changed();
        return {};
      }),
  };
}
