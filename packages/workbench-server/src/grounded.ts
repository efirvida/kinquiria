/**
 * Grounded conversation on the server (ADR-0029 units U2 and U3): the session's hit registry, the resolver
 * that turns the handles in the agent's text into numbered citations, the retrieve-before-answer check's
 * bookkeeping, and the trace in plain words.
 *
 * Everything here is pure: `agent.ts` feeds it the driver's events and puts what it returns into the transcript.
 * The registry is built from what the scoped retrieval tools returned (the tool's own result, which the agent read too),
 * so a handle the agent writes that no result carried resolves to nothing and is counted as unresolved.
 */

import { contentHash } from "@kinquiria/core/content-hash";
import { isPlainObject } from "@kinquiria/core/guards";
import { GAP_MARKER, type GroundedHit } from "@kinquiria/harness";
import { snippet } from "@kinquiria/library";
import type { AgentItem, AnswerSegment, GroundedCitation } from "./methods.js";

const HANDLE_ONE = /^\[\[([hn]):(\d+)\]\]$/;
const HANDLES = /\[\[([hn]):(\d+)\]\]/g;

/**
 * The tools whose results build the registry and count as a retrieval over the scope. They are the project's
 * own (ADR-0029 decision 6): in a grounded session the harness scopes them and puts a handle on each hit.
 */
export const RETRIEVAL_TOOLS: ReadonlySet<string> = new Set([
  "library_retrieve",
  "library_search_across",
  "library_read",
  "workspace_search",
]);

/** The result of a tool as a record: Pi's `{ content, details }`, a JSON string, or the details themselves. */
function resultRecord(result: unknown): Record<string, unknown> | undefined {
  if (typeof result === "string") {
    try {
      const value: unknown = JSON.parse(result);
      return isPlainObject(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }
  if (!isPlainObject(result)) return undefined;
  if (isPlainObject(result.details) && Array.isArray(result.details.hits)) return result.details;
  if (Array.isArray(result.hits)) return result;
  const text = Array.isArray(result.content)
    ? result.content
        .map((part) => (isPlainObject(part) && typeof part.text === "string" ? part.text : ""))
        .join("")
    : "";
  return text === "" ? undefined : resultRecord(text);
}

const asHit = (value: unknown): GroundedHit | undefined => {
  if (!isPlainObject(value)) return undefined;
  const { handle, kind, label, text, score } = value;
  if (typeof handle !== "string" || !HANDLE_ONE.test(handle)) return undefined;
  if (kind !== "passage" && kind !== "note") return undefined;
  if (typeof label !== "string" || typeof text !== "string") return undefined;
  // A note never carries a literature handle, and a passage never a note handle: the kind letter is the rule.
  if ((kind === "note") !== handle.startsWith("[[n:")) return undefined;
  return { ...(value as unknown as GroundedHit), score: typeof score === "number" ? score : 0 };
};

export interface SearchOutcome {
  readonly status: "ok" | "no_evidence";
  readonly hits: readonly GroundedHit[];
}

/** What a scoped retrieval result holds, or nothing when it is not one. */
export function searchOutcome(result: unknown): SearchOutcome | undefined {
  const record = resultRecord(result);
  if (record === undefined || !Array.isArray(record.hits)) return undefined;
  const hits = record.hits.flatMap((hit) => {
    const found = asHit(hit);
    return found === undefined ? [] : [found];
  });
  return { status: hits.length > 0 ? "ok" : "no_evidence", hits };
}

/** Every hit a session's searches returned, by handle. Persisted with the session. */
export class HitRegistry {
  private readonly hits = new Map<string, GroundedHit>();
  constructor(initial: readonly GroundedHit[] = []) {
    for (const hit of initial) this.hits.set(hit.handle, hit);
  }
  add(hit: GroundedHit): void {
    this.hits.set(hit.handle, hit);
  }
  get(handle: string): GroundedHit | undefined {
    return this.hits.get(handle);
  }
  all(): GroundedHit[] {
    return [...this.hits.values()];
  }
}

/** What one turn (one prompt) has gathered. */
export interface Turn {
  readonly number: number;
  /** Handle → citation number, by first appearance in the turn. */
  readonly numbering: Map<string, number>;
  readonly order: string[];
  /** Handle → the statement it was first written after. */
  readonly said: Map<string, string>;
  readonly unresolved: Set<string>;
  /** Searches over the scope that returned (not failed). */
  searches: number;
  /** The queries of searches that found nothing. */
  readonly empty: string[];
  /** The gap lines the agent wrote, by the text item they are in. */
  readonly gaps: Map<string, string[]>;
  /** Whether the agent wrote any answer text. */
  answered: boolean;
}

export const newTurn = (number: number): Turn => ({
  number,
  numbering: new Map(),
  order: [],
  said: new Map(),
  unresolved: new Set(),
  searches: 0,
  empty: [],
  gaps: new Map(),
  answered: false,
});

/**
 * The marker wherever the agent wrote it in a line, with the emphasis Markdown puts around it ("**…:**", "**…**:"): the
 * person reads it in their language from the turn's gaps, never as the agent typed it.
 */
const GAP_IN_LINE = new RegExp(
  `[*_]{0,3}${GAP_MARKER.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[*_]{0,3}\\s*:[*_]{0,3}\\s*(.*)$`,
  "i",
);
/** What only dresses a line: the mark of a list, of a quotation or of a heading. */
const DRESS = /^\s*(?:(?:[-*+]|\d+[.)]|>|#{1,6})\s*)*/;
// A handle or a record still being typed at the end of streamed text: `[`, `[[`, `[[h:3]`, `[[R-4645c63a -> R-9`.
const PARTIAL_HANDLE = /\[(?:\[[^\][\n]{0,40}\]?)?$/;

export interface ResolvedText {
  /** The text with each citation as `[n]` (`[?]` when unresolved), gap lines kept out. */
  readonly text: string;
  readonly segments: AnswerSegment[];
}

/**
 * The agent's text for the person: handles become citations numbered by first appearance in the turn, gap lines
 * are taken out into the turn's gaps, and a handle being typed is not shown. Pure apart from the turn it fills.
 */
export function resolveText(
  textId: string,
  raw: string,
  registry: HitRegistry,
  turn: Turn,
): ResolvedText {
  let source = raw.replace(PARTIAL_HANDLE, "");
  const lines = source.split("\n");
  const last = (lines.at(-1) ?? "")
    .replace(DRESS, "")
    .replace(/^[*_]{1,3}/, "")
    .trim();
  if (last.length >= 4 && GAP_MARKER.toLowerCase().startsWith(last.toLowerCase())) lines.pop();
  const gaps: string[] = [];
  const kept: string[] = [];
  for (const line of lines) {
    const gap = GAP_IN_LINE.exec(line);
    if (gap === null) {
      kept.push(line);
      continue;
    }
    // Written at the end of a paragraph: the words before it are of the answer.
    const before = line.slice(0, gap.index);
    if (before.replace(DRESS, "") !== "") kept.push(before.trimEnd());
    const said = (gap[1] ?? "").replace(HANDLES, "").replace(/\s+/g, " ").trim();
    if (said !== "") gaps.push(said);
  }
  turn.gaps.set(textId, gaps);
  source = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\s+$/, "");

  const segments: AnswerSegment[] = [];
  const push = (segment: AnswerSegment): void => {
    const before = segments.at(-1);
    if (segment.kind === "text" && before?.kind === "text")
      segments[segments.length - 1] = { kind: "text", text: before.text + segment.text };
    else if (segment.kind === "text" && segment.text === "") return;
    else segments.push(segment);
  };
  let at = 0;
  for (const match of source.matchAll(HANDLES)) {
    const handle = match[0];
    const start = match.index ?? 0;
    // A citation sits against the statement it supports: drop the one space before it.
    push({ kind: "text", text: source.slice(at, start).replace(/ $/, "") });
    at = start + handle.length;
    if (registry.get(handle) === undefined) {
      turn.unresolved.add(handle);
      push({ kind: "unresolved" });
      continue;
    }
    let n = turn.numbering.get(handle);
    if (n === undefined) {
      n = turn.numbering.size + 1;
      turn.numbering.set(handle, n);
      turn.order.push(handle);
    }
    if (!turn.said.has(handle)) turn.said.set(handle, statementBefore(source, start));
    push({ kind: "citation", n });
  }
  push({ kind: "text", text: source.slice(at) });
  const text = segments
    .map((s) => (s.kind === "text" ? s.text : s.kind === "citation" ? `[${s.n}]` : "[?]"))
    .join("");
  return { text, segments };
}

/** The sentence that ends at a place of a text, or its line when it is one: what a citation there supports. */
const statementBefore = (source: string, at: number): string => {
  const line = source.slice(source.lastIndexOf("\n", at - 1) + 1, at).replace(HANDLES, "");
  return line.split(/(?<=[.!?])\s+(?=\p{Lu})/u).at(-1) ?? line;
};

/** A source named in the words of an answer: its characters in the text, and the passage they open. */
export type NamedSource = NonNullable<Extract<AgentItem, { kind: "agent_text" }>["cites"]>[number];
const HANDLE_GROUP = /[ \t]*\[\[[hn]:\d+\]\](?:[ \t]*[,;]?[ \t]*\[\[[hn]:\d+\]\])*/;

/**
 * A record of the project named in the words of an answer (ADR-0091 decision 5): a claim, or a figure or a table that was
 * kept. The characters `at` to `end` are its name; what is drawn there is read from the record and never from the answer.
 */
export type NamedRecord = NonNullable<
  Extract<AgentItem, { kind: "agent_text" }>["records"]
>[number];
export interface RecordName {
  readonly name: string;
  readonly type: "claim" | "figure" | "table";
  /** The table kept later from the same place. */
  readonly newer?: string;
}
/** The most results drawn after an answer that names them and draws none of them itself. */
const MOST_AFTER = 3;
// `[[C-004]]`, `[[R-4645c63a]]`, `[[R-4645c63a -> R-9b01c2d3]]`, or the id alone in a sentence, also between code marks.
const RECORD_ID = "(?:C-\\d{3,}|R-[0-9a-f]{8})";
const RECORD = `\\[\\[[ \\t]*(${RECORD_ID})(?:[ \\t]*(?:->|→)[ \\t]*(${RECORD_ID}))?[ \\t]*\\]\\]|(?<![\\w/[-])(${RECORD_ID})(?![\\w/-])|(?<!\`)\`(${RECORD_ID})\`(?!\`)`;
const NAMED = new RegExp(`${HANDLE_GROUP.source}|${RECORD}`, "g");

/** Whether a place of a text is inside code, where an id is only its characters. */
const inCode = (source: string, at: number): boolean => {
  const before = source.slice(0, at);
  if ((before.match(/^[ \t]*```/gm)?.length ?? 0) % 2 === 1) return true;
  const line = before.slice(before.lastIndexOf("\n") + 1);
  return (line.match(/`/g)?.length ?? 0) % 2 === 1;
};
/** Whether a match is all its line holds: then the record is drawn there, and not only named. */
const aloneOnLine = (source: string, from: number, to: number): boolean => {
  const end = source.indexOf("\n", to);
  return (
    source.slice(source.lastIndexOf("\n", from - 1) + 1, from).trim() === "" &&
    source.slice(to, end < 0 ? undefined : end).trim() === ""
  );
};
/** "Okonkwo et al. 2019 · p. 7 · §4.1" as a person writes it in a sentence. */
const inWords = (label: string): string => {
  const [who = label, ...where] = label.split(" · ");
  const place = where.find((part) => part.startsWith("p. ")) ?? where[0];
  return place === undefined ? who : `${who}, ${place}`;
};

/**
 * The text of an answer that is not tied to chosen sources: each handle becomes the source's name in parentheses
 * (agent.html, `a.cite`), and a handle no search gave is left out. A record that `nameOf` knows becomes its name; one it
 * does not know stays as the words it was. A kept result that is named and not drawn is drawn after the text: the person
 * sees it whether or not the model asked for it, and an older table with its newer one is what changed. `marks` are places in the text, moved with it.
 */
export function nameSources<M extends { readonly at: number }>(
  raw: string,
  registry: HitRegistry,
  marks: readonly M[],
  nameOf: (id: string) => RecordName | undefined = () => undefined,
): { text: string; cites: NamedSource[]; records: NamedRecord[]; marks: M[] } {
  const source = raw.replace(PARTIAL_HANDLE, "");
  const cites: NamedSource[] = [];
  const records: NamedRecord[] = [];
  const moved: { from: number; by: number }[] = [];
  let text = "";
  let at = 0;
  const mentioned = new Set<string>();
  /** Writes the names of what the match says, each marked, or its words when a record is not known. */
  const name = (from: number, to: number, ids: readonly string[]): void => {
    const known = ids.flatMap((id) => {
      const found = nameOf(id);
      return found === undefined ? [] : [{ id, ...found }];
    });
    const [first, second] = known;
    if (first === undefined || known.length < ids.length) {
      text += ids.join(" → ");
      return;
    }
    for (const { id, type } of known) if (type !== "claim") mentioned.add(id);
    const card = aloneOnLine(source, from, to) ? { card: true as const } : {};
    if (second !== undefined && first.type === "table" && second.type === "table") {
      const start = text.length;
      text += second.name;
      if (card.card)
        records.push({ at: start, end: text.length, id: first.id, newer: second.id, ...card });
      return;
    }
    known.forEach((one, index) => {
      if (index > 0) text += card.card ? "\n\n" : " → ";
      const start = text.length;
      text += one.name;
      // In a sentence the title of a result is its name; a claim is drawn with its checks.
      if (card.card || one.type === "claim")
        records.push({ at: start, end: text.length, id: one.id, ...card });
    });
  };
  for (const match of source.matchAll(NAMED)) {
    const id = match[1] ?? match[3] ?? match[4];
    if (id !== undefined && match[1] === undefined) {
      if (inCode(source, match.index)) continue;
      if (match[4] !== undefined && nameOf(id) === undefined) continue;
    }
    text += source.slice(at, match.index);
    at = match.index + match[0].length;
    if (id !== undefined) {
      name(match.index, at, match[2] === undefined ? [id] : [id, match[2]]);
      moved.push({ from: at, by: text.length - at });
      continue;
    }
    const hits = new Map<string, GroundedHit>();
    for (const [handle] of match[0].matchAll(HANDLES)) {
      const hit = registry.get(handle);
      if (hit !== undefined && !hits.has(inWords(hit.label))) hits.set(inWords(hit.label), hit);
    }
    if (hits.size > 0) {
      const line = text.slice(text.lastIndexOf("\n") + 1);
      const inside = line.split("(").length > line.split(")").length;
      if (line.trim() !== "" && !line.endsWith("(")) text += " ";
      if (!inside) text += "(";
      let first = true;
      for (const [label, hit] of hits) {
        if (!first) text += "; ";
        first = false;
        const start = text.length;
        text += label;
        cites.push({
          at: start,
          end: text.length,
          quote: snippet(hit.text, statementBefore(source, match.index), 300).text,
          ...(hit.qualifiedRef === undefined ? {} : { ref: hit.qualifiedRef }),
          ...(hit.page === undefined ? {} : { page: hit.page }),
        });
      }
      if (!inside) text += ")";
    }
    moved.push({ from: at, by: text.length - at });
  }
  text += source.slice(at);
  const drawn = new Set(records.flatMap(({ id, newer, card }) => (card ? [id, newer] : [])));
  const left = [...mentioned].filter((id) => !drawn.has(id));
  const pairs = left.flatMap((id) => {
    const newer = nameOf(id)?.newer;
    return newer !== undefined && left.includes(newer) ? [{ id, newer }] : [];
  });
  const alone = left
    .filter((one) => !pairs.some(({ id, newer }) => one === id || one === newer))
    .map((id) => ({ id }));
  for (const one of [...pairs, ...alone].slice(0, MOST_AFTER))
    records.push({ at: text.length, end: text.length, ...one, card: true });
  return {
    text,
    cites,
    records,
    marks: marks.map((mark) => ({
      ...mark,
      at: Math.min(text.length, mark.at + (moved.findLast(({ from }) => from <= mark.at)?.by ?? 0)),
    })),
  };
}

/**
 * The citation a resolved hit becomes. `quote` is of the hit's stored text, nothing the model wrote: the part of the passage
 * that is nearest to what the answer says there (`said`).
 */
export function citationOf(hit: GroundedHit, n: number, said = ""): GroundedCitation {
  const quote = snippet(hit.text, said).text;
  return {
    n,
    kind: hit.kind,
    evidence:
      hit.kind === "passage" ? "literature" : hit.by === "agent" ? "agent-note" : "your-note",
    label: hit.label,
    stale: false,
    quote,
    quoteHash: contentHash(quote),
    ...(hit.libraryId === undefined ? {} : { libraryId: hit.libraryId }),
    ...(hit.sourceId === undefined ? {} : { sourceId: hit.sourceId }),
    ...(hit.qualifiedRef === undefined ? {} : { qualifiedRef: hit.qualifiedRef }),
    ...(hit.textAssetId === undefined ? {} : { textAssetId: hit.textAssetId }),
    ...(hit.locator === undefined ? {} : { locator: hit.locator }),
    ...(hit.block === undefined ? {} : { block: { start: hit.block.start, end: hit.block.end } }),
    ...(hit.page === undefined ? {} : { page: hit.page }),
    ...(hit.section === undefined ? {} : { section: hit.section }),
    ...(hit.abstractOnly ? { abstractOnly: true } : {}),
    ...(hit.noteId === undefined ? {} : { noteId: hit.noteId }),
    ...(hit.notePath === undefined ? {} : { notePath: hit.notePath }),
  };
}

export interface TurnSummary {
  readonly state: "grounded" | "ungrounded";
  readonly searches: number;
  readonly citations: GroundedCitation[];
  readonly unresolved: number;
  readonly gaps: { text: string; origin: "agent" | "search" }[];
}

/**
 * The end of a turn. A turn that answered with no search over the scope is `ungrounded` (ADR-0029 decision 2); this
 * is bookkeeping in the code, not a line in the prompt. Gaps are the agent's own lines, and, when it wrote none and
 * every search of the turn found nothing, one per query that found nothing.
 */
export function summarize(turn: Turn, registry: HitRegistry): TurnSummary | undefined {
  if (!turn.answered && turn.order.length === 0 && turn.unresolved.size === 0) return undefined;
  const agent = [...turn.gaps.values()].flat();
  const searched = turn.searches > 0;
  const nothingFound = searched && turn.empty.length === turn.searches;
  const gaps: TurnSummary["gaps"] = agent.map((text) => ({ text, origin: "agent" }));
  if (gaps.length === 0 && nothingFound)
    for (const query of new Set(turn.empty)) gaps.push({ text: `“${query}”`, origin: "search" });
  return {
    state: turn.answered && !searched ? "ungrounded" : "grounded",
    searches: turn.searches,
    citations: turn.order.flatMap((handle, index) => {
      const hit = registry.get(handle);
      return hit === undefined ? [] : [citationOf(hit, index + 1, turn.said.get(handle))];
    }),
    unresolved: turn.unresolved.size,
    gaps,
  };
}

// ---- the trace in plain words (ADR-0029 decision 11) -------------------------------------------------------

export interface Words {
  /** The work, as a short phrase: becomes the item's `tool`. */
  readonly tool: string;
  /** The whole line the transcript shows. */
  readonly summary: string;
  /** A search of the person's own sources, for the page to say in their language. */
  readonly looked?: Looked;
}

export interface Looked {
  /** The library, when only one was looked in; else all of them, or the notes. */
  readonly library?: string;
  readonly notes?: boolean;
  readonly query: string;
  /** What was found; absent while it looks and when it failed. */
  readonly found?: {
    readonly passages: number;
    readonly sources: number;
    readonly libraries: readonly string[];
    readonly inNotes: number;
    /** Matched on the meaning too, not only on the words. */
    readonly meaning: boolean;
  };
}

const shorten = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export interface Places {
  /** Name of a library by id. */
  name(id: string): string;
  /** Name of a library by its root (a path as the agent passed it), when it is one of the project's. */
  nameOfRoot(root: string): string | undefined;
  /** Libraries and notes in scope now. */
  readonly libraries: readonly string[];
  readonly notes: boolean;
}

/** What a grounded turn's tool is called to the person. The exact call goes to the session's log. */
export function plainWords(
  tool: string,
  input: unknown,
  outcome: { readonly outcome?: SearchOutcome; readonly failed?: boolean },
  places: Places,
): Words {
  const finished = outcome.outcome !== undefined || outcome.failed === true;
  if (tool === "library_read") {
    const said = outcome.outcome?.hits[0]?.label.split(" · ")[0];
    const page =
      isPlainObject(input) && typeof input.page === "number" ? `, page ${input.page}` : "";
    const verb = outcome.failed ? "Could not read" : finished ? "Read" : "Reading";
    return { tool: `${verb} a source`, summary: `${verb} ${said ?? "a source"}${page}` };
  }
  if (RETRIEVAL_TOOLS.has(tool)) {
    const args = isPlainObject(input) ? input : {};
    const query = typeof args.query === "string" ? shorten(args.query.trim(), 80) : "";
    const root =
      tool === "library_retrieve" && typeof args.libraryRoot === "string"
        ? args.libraryRoot
        : undefined;
    const one = root === undefined ? undefined : places.nameOfRoot(root);
    const subject =
      tool === "workspace_search"
        ? "your notes"
        : one !== undefined
          ? `Library ‘${one}’`
          : "your libraries";
    const looked = one !== undefined;
    const verb = outcome.failed
      ? looked
        ? "Could not look in"
        : "Could not search"
      : looked
        ? finished
          ? "Looked in"
          : "Looking in"
        : finished
          ? "Searched"
          : "Searching";
    const head = `${verb} ${subject}${query === "" ? "" : ` for “${query}”`}`;
    const tail = outcome.outcome;
    const asked = {
      ...(one === undefined ? {} : { library: one }),
      ...(tool === "workspace_search" ? { notes: true } : {}),
      query,
    };
    if (tail === undefined) return { tool: `${verb} ${subject}`, summary: head, looked: asked };
    const passages = tail.hits.filter((hit) => hit.kind === "passage");
    const notes = tail.hits.filter((hit) => hit.kind === "note");
    const summary = `${head} · ${tail.hits.length === 0 ? "no passages" : plural(tail.hits.length, "passage", "passages")}`;
    const sources = new Set(passages.map((hit) => `${hit.libraryId}/${hit.sourceId}`)).size;
    const where = [...new Set(passages.map((hit) => hit.libraryId ?? ""))]
      .filter((id) => id !== "")
      .map((id) => places.name(id));
    const meaning = tail.hits.some((hit) => hit.meaning === true);
    return {
      tool: `${verb} ${subject}`,
      summary,
      looked: {
        ...asked,
        found: {
          passages: passages.length,
          sources,
          libraries: where,
          inNotes: notes.length,
          meaning,
        },
      },
    };
  }
  if (tool === "library_sources")
    return {
      tool: "Looked through your libraries",
      summary: "Looked through the records of your libraries",
    };
  if (tool === "claim_check")
    return { tool: "Checked a claim", summary: "Recorded a check of a claim" };
  if (tool === "ledger_claims")
    return { tool: "Read your claims", summary: "Read the claims of the project" };
  if (tool === "table_columns")
    return { tool: "Read the columns of a table", summary: "Read what the columns are" };
  if (tool === "table_describe")
    return { tool: "Described the columns of a table", summary: "Wrote what the columns are" };
  if (tool === "reading_list")
    return { tool: "Read your reading list", summary: "Read what you marked to read and as read" };
  if (tool === "study_plan")
    return { tool: "Read the study plan", summary: "Read the plan of the study" };
  if (tool === "deposit_package")
    return { tool: "Read the package to deposit", summary: "Read the package to deposit" };
  if (tool === "kept_results")
    return { tool: "Read your results", summary: "Read the kept figures and tables" };
  if (tool === "results_check")
    return { tool: "Read your results", summary: "Read the kept figures and tables" };
  return {
    tool: "Worked in the project",
    summary: finished ? "Worked in the project" : "Working in the project",
  };
}
