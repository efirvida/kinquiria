import type { QueryNode } from "./query.js";

/** Thrown when a provider's syntax cannot express part of a query. */
export class UnsupportedQuery extends Error {}

export interface Dialect {
  leaf(node: Extract<QueryNode, { kind: "term" | "phrase" }>): string;
  readonly and: string;
  readonly or: string;
  /** `binary`: `<positive> OP <negated>`; `prefix`: `OP<item>` anywhere. Absent: no negation. */
  readonly not?:
    | { readonly kind: "binary"; readonly op: string }
    | { readonly kind: "prefix"; readonly op: string };
}

/** Render a query in a provider's syntax, fully parenthesised, or throw `UnsupportedQuery`. */
export function render(node: QueryNode, dialect: Dialect): string {
  switch (node.kind) {
    case "term":
    case "phrase":
      return dialect.leaf(node);
    case "not": {
      if (dialect.not?.kind !== "prefix")
        throw new UnsupportedQuery("a negation needs something to subtract from");
      return `${dialect.not.op}${render(node.item, dialect)}`;
    }
    case "or": {
      if (node.items.some((item) => item.kind === "not") && dialect.not?.kind !== "prefix") {
        throw new UnsupportedQuery("a negation inside OR cannot be expressed");
      }
      return `(${node.items.map((item) => render(item, dialect)).join(` ${dialect.or} `)})`;
    }
    case "and": {
      if (dialect.not?.kind === "prefix")
        return `(${node.items.map((item) => render(item, dialect)).join(` ${dialect.and} `)})`;
      const positives = node.items.filter((item) => item.kind !== "not");
      const negatives = node.items.filter(
        (item): item is Extract<QueryNode, { kind: "not" }> => item.kind === "not",
      );
      if (negatives.length > 0 && (dialect.not === undefined || positives.length === 0)) {
        throw new UnsupportedQuery("a negation needs something to subtract from");
      }
      const first = positives.map((item) => render(item, dialect));
      let text = first.length === 1 ? (first[0] as string) : `(${first.join(` ${dialect.and} `)})`;
      for (const negative of negatives)
        text = `(${text} ${dialect.not?.op} ${render(negative.item, dialect)})`;
      return text;
    }
  }
}
