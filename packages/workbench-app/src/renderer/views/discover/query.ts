import type { Methods } from "@gentle-science/workbench-server/protocol";

type QueryNode = Extract<Methods["discover.parse"]["result"], { ok: true }>["query"];

export interface Term {
  name: string;
  conceptId?: string;
  labels?: readonly string[];
  field?: "title" | "abstract" | "author";
  kind?: "term" | "phrase";
}
export interface Group {
  not: boolean;
  terms: readonly Term[];
}
export type Expansion = "none" | "normal-form" | "concepts";

/** Only syntax goes to discover.parse/search; scope is sent in the protocol's separate fields. */
export function typedQuery(groups: readonly Group[], expansion: Expansion): string {
  return groups
    .filter((g) => g.terms.length)
    .map((group, index) => {
      const terms = [
        ...new Set(
          group.terms.flatMap((term) => {
            const labels =
              expansion === "concepts" ? [term.name, ...(term.labels ?? [])] : [term.name];
            return labels.map((label) => {
              if (label.includes('"'))
                throw new Error("A query term cannot contain a double quote.");
              return `${term.field ? `${term.field}:` : ""}${term.kind === "term" && label === term.name ? label : `"${label}"`}`;
            });
          }),
        ),
      ];
      return `${group.not ? "NOT " : index ? "AND " : ""}${terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0]}`;
    })
    .join("\n");
}

/** A plan is loaded only if its tree can be represented without changing its boolean meaning. */
export function fromQuery(node: QueryNode, concepts: readonly Term[] = []): Group[] {
  const rows = node.kind === "and" ? node.items : [node];
  return rows.map((row) => {
    const not = row.kind === "not";
    const item = row.kind === "not" ? row.item : row;
    const terms = item.kind === "or" ? item.items : [item];
    return {
      not,
      terms: terms.map((term) => {
        if (term.kind !== "phrase" && term.kind !== "term")
          throw new Error(
            `Cannot load this plan: ${term.kind === "not" && item.kind === "or" ? "negation inside an OR group" : "nested logic inside a group"} cannot be shown in the concept builder without changing the query.`,
          );
        const concept = concepts.find(
          (c) => c.name === term.value || c.labels?.includes(term.value),
        );
        return {
          name: term.value,
          kind: term.kind,
          ...(term.field ? { field: term.field } : {}),
          ...(concept?.conceptId ? { conceptId: concept.conceptId } : {}),
        };
      }),
    };
  });
}
