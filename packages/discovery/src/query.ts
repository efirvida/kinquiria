/**
 * The typed boolean query — ADR-0008 decision 2.
 *
 * One small structure every connector translates to its provider's syntax.
 * Precedence is NOT over AND over OR; adjacency means AND; operators are
 * upper-case, so a lower-case "and" is an ordinary word. A text that cannot be
 * read is an error, never a guess.
 */

export const QUERY_FIELDS = ["title", "abstract", "author"] as const;
export type QueryField = (typeof QUERY_FIELDS)[number];

export type QueryNode =
  | { readonly kind: "term"; readonly value: string; readonly field?: QueryField }
  | { readonly kind: "phrase"; readonly value: string; readonly field?: QueryField }
  | { readonly kind: "and"; readonly items: readonly QueryNode[] }
  | { readonly kind: "or"; readonly items: readonly QueryNode[] }
  | { readonly kind: "not"; readonly item: QueryNode };

type Token =
  | { readonly t: "(" | ")" | "AND" | "OR" | "NOT" }
  | { readonly t: "word" | "quoted"; readonly value: string; readonly field?: QueryField };

function fail(why: string): never {
  throw new Error(`invalid query: ${why}`);
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "(" || c === ")") {
      tokens.push({ t: c });
      i++;
      continue;
    }
    let field: QueryField | undefined;
    const prefix = /^(title|abstract|author):/.exec(text.slice(i));
    if (prefix !== null) {
      field = prefix[1] as QueryField;
      i += prefix[0].length;
    }
    if (text[i] === '"') {
      const end = text.indexOf('"', i + 1);
      if (end < 0) fail("unterminated quote");
      const value = text.slice(i + 1, end).trim();
      if (value === "") fail("empty phrase");
      tokens.push({ t: "quoted", value, ...(field ? { field } : {}) });
      i = end + 1;
      continue;
    }
    let j = i;
    while (j < text.length && !/[\s()"]/.test(text[j] as string)) j++;
    const word = text.slice(i, j);
    if (word === "") fail(`unexpected character at ${i}`);
    i = j;
    if (field === undefined && (word === "AND" || word === "OR" || word === "NOT"))
      tokens.push({ t: word });
    else tokens.push({ t: "word", value: word, ...(field ? { field } : {}) });
  }
  return tokens;
}

export function parseQuery(text: string): QueryNode {
  const tokens = tokenize(text);
  if (tokens.length === 0) fail("empty");
  let at = 0;
  const peek = () => tokens[at];

  const primary = (): QueryNode => {
    const token = tokens[at++];
    if (token === undefined) return fail("unexpected end");
    if (token.t === "(") {
      const inner = orExpr();
      if (tokens[at++]?.t !== ")") fail("missing )");
      return inner;
    }
    if (token.t === "word")
      return { kind: "term", value: token.value, ...(token.field ? { field: token.field } : {}) };
    if (token.t === "quoted")
      return { kind: "phrase", value: token.value, ...(token.field ? { field: token.field } : {}) };
    return fail(`unexpected ${token.t}`);
  };
  const unary = (): QueryNode => {
    if (peek()?.t === "NOT") {
      at++;
      return { kind: "not", item: unary() };
    }
    return primary();
  };
  const andExpr = (): QueryNode => {
    const items = [unary()];
    while (peek() !== undefined && peek()?.t !== "OR" && peek()?.t !== ")") {
      if (peek()?.t === "AND") at++;
      items.push(unary());
    }
    return items.length === 1 ? (items[0] as QueryNode) : { kind: "and", items };
  };
  const orExpr = (): QueryNode => {
    const items = [andExpr()];
    while (peek()?.t === "OR") {
      at++;
      items.push(andExpr());
    }
    return items.length === 1 ? (items[0] as QueryNode) : { kind: "or", items };
  };

  const result = orExpr();
  if (at < tokens.length) fail(`unexpected ${tokens[at]?.t}`);
  return result;
}

/** A canonical, fully parenthesised text, recorded with the query and reparsable by `parseQuery`. */
export function formatQuery(node: QueryNode): string {
  switch (node.kind) {
    case "term":
      return `${node.field ? `${node.field}:` : ""}${node.value}`;
    case "phrase":
      return `${node.field ? `${node.field}:` : ""}"${node.value}"`;
    case "not":
      return `NOT ${formatQuery(node.item)}`;
    case "and":
      return `(${node.items.map(formatQuery).join(" AND ")})`;
    case "or":
      return `(${node.items.map(formatQuery).join(" OR ")})`;
  }
}

/** Every node, depth first. */
export function* walk(node: QueryNode): Generator<QueryNode> {
  yield node;
  if (node.kind === "and" || node.kind === "or") for (const item of node.items) yield* walk(item);
  if (node.kind === "not") yield* walk(node.item);
}
