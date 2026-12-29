/** Offline project choices; approved vocabulary concepts are recognised read-only. */
import {
  addProjectKeywords,
  listProjectKeywords,
  listSelection,
  projectKeywordKey,
} from "@kinquiria/harness";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { domain, domainAsync } from "./errors.js";
import type { Methods } from "./methods.js";

export function createKeywordsService(options: {
  workspace: string;
  now: () => Date;
  concepts: () => Methods["discover.concepts"]["result"];
  changed: () => void;
}) {
  const visible = () =>
    listProjectKeywords(options.workspace).map(({ from: _from, actor: _actor, ...entry }) => entry);
  return {
    list: () => domain(() => ({ keywords: visible() })),
    add: (params: Methods["keywords.project.add"]["params"]) =>
      domainAsync(async () => {
        const result = await addProjectKeywords(
          options.workspace,
          params.labels.map(({ label, libraryId, sourceId, workKey }) => ({
            label,
            from: {
              ...(libraryId === undefined ? {} : { library: libraryId }),
              ...(sourceId === undefined ? {} : { sourceId }),
              ...(workKey === undefined ? {} : { workKey }),
            },
          })),
          "person",
          options.now().toISOString(),
        );
        options.changed();
        return {
          added: result.added,
          existing: result.existing,
          keywords: result.keywords.map(({ from: _from, actor: _actor, ...entry }) => entry),
        };
      }),
    recognise: ({
      labels,
    }: Methods["keywords.recognise"]["params"]): Methods["keywords.recognise"]["result"] =>
      domain(() => {
        const base = new Set(listProjectKeywords(options.workspace).map((entry) => entry.key));
        // What the project selected (ADR-0038 decision 5) counts as the project's own, beside the older project keywords.
        const selected = new Set(
          listSelection(options.workspace)
            .filter((item) => item.kind === "keyword")
            .map((item) => item.id),
        );
        const concepts = options.concepts().concepts;
        return {
          recognised: labels.flatMap<Methods["keywords.recognise"]["result"]["recognised"][number]>(
            (label) => {
              const key = projectKeywordKey(label);
              if (base.has(key) || selected.has(normalizeKeyword(label)))
                return [{ label, by: "project" as const }];
              const concept = concepts.find((concept) =>
                [concept.name, ...concept.labels].some((known) => projectKeywordKey(known) === key),
              );
              return concept ? [{ label, by: "concept" as const, concept: concept.name }] : [];
            },
          ),
        };
      }),
  };
}
