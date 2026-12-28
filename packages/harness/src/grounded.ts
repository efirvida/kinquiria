/**
 * Grounded conversation — ADR-0029 decisions 1 to 3, 6 and 9, and its 2026-11-04 amendment (units U1 and U2).
 *
 * In a grounded Research session the agent answers from a scope the person ticked: some libraries of the
 * project, and the project's notes. Conversational retrieval stays inside the tools that already exist
 * (`library_retrieve`, `library_search_across`, `workspace_search`; ADR-0029 decision 6, ADR-0018 decision 5), and
 * this extension makes them speak for the session, through two Pi hooks and no tool of its own:
 *
 *   tool_call    the scope is enforced BEFORE the tool runs, whatever the agent passed: a library outside the
 *                scope is refused with a result that says so; `library_search_across` is narrowed to the scope's
 *                libraries (it has no way to name others), `workspace_search` leaves the notes out when they are
 *                not ticked.
 *   tool_result  every hit comes back with a HANDLE, the stored text, a label from the library record and the
 *                locator, per-source and per-call limits applied, and a `scoped` note saying what was searched.
 *
 * The scope is the session's, held by the host behind `GroundedPort`, and a change applies to the next call.
 *
 * HANDLES. `[[h:N]]` names a passage of a library source; `[[n:N]]` names a passage of a note. N counts up in the
 * session (the host owns the counter, so a reopened session never reuses one). The kind letter is the enforcement
 * of ADR-0029 decision 9: a note can never carry an `h` handle, so the resolver can tell a statement about the
 * literature from one resting on a note, and an agent-written note is never evidence for the literature. The host
 * reads the hits out of the tool's result (the JSON the agent read) to build the session's hit registry; it
 * never trusts a handle that no result carried.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Locator, parseNote } from "@kinquiria/core";
import {
  DEFAULT_PASSAGES,
  LibraryCatalog,
  qualifyRef,
  type SourceView,
  sourceViews,
} from "@kinquiria/library";
import { GROUNDED_BRIEF } from "./delegation/grounding.js";
import { type NoteLibrary, noteFile } from "./note-files.js";

/** A handle in the agent's text: `[[h:3]]` (a library passage) or `[[n:4]]` (a note passage). */
export const HANDLE = /\[\[([hn]):(\d+)\]\]/g;
/** The line the agent writes for what the scope does not hold: the marker, then what was not found. */
export const GAP_MARKER = "Not found in the selected sources:";
/** No more than this many hits from one source in one call, so one long paper cannot fill the answer. */
export const MAX_HITS_PER_SOURCE = 2;
/** The most hits one call returns to a grounded session. */
export const GROUNDED_RESULT_CAP = 12;

export interface GroundedLibrary {
  readonly id: string;
  readonly name: string;
  readonly root: string;
}

/** What one session may search. */
export interface GroundedScope {
  readonly workspace: string;
  readonly libraries: readonly GroundedLibrary[];
  /** The project's notes, when they are in scope. `dir` holds the note files. */
  readonly notes?: {
    readonly dir: string;
    readonly label: string;
    /** The libraries that can hold notes the project shared; those of the scope when absent. */
    readonly libraries?: readonly NoteLibrary[];
  };
}

/** The host's side: the live scope of the session and the session's handle counter. */
export interface GroundedPort {
  scope(): GroundedScope;
  /** The next handle number of the session. */
  handle(): number;
}

/** One hit as the agent and the host see it. `text` is the stored text of the hit, verbatim. */
export interface GroundedHit {
  readonly handle: string;
  readonly kind: "passage" | "note";
  /** "Okonkwo et al. 2019 · p. 7 · §4.1" for a passage; "Your note · <title>" or "Agent-written note · <title>". */
  readonly label: string;
  readonly text: string;
  readonly score: number;
  readonly weak?: boolean;
  /** The hit was found by meaning, not only by the words of the query. */
  readonly meaning?: boolean;
  // A library passage (ADR-0006 locator and the block it came from).
  readonly libraryId?: string;
  readonly sourceId?: string;
  readonly qualifiedRef?: string;
  readonly textAssetId?: string;
  readonly locator?: Locator;
  readonly block?: { readonly start: number; readonly end: number };
  readonly page?: number;
  readonly section?: string;
  /** The source has no full text: this passage is from its abstract. */
  readonly abstractOnly?: boolean;
  // A note passage.
  readonly noteId?: string;
  readonly notePath?: string;
  readonly by?: "person" | "agent";
}

/** How an answer names what it rests on in a session that is not tied to chosen sources. */
const CITE_OPEN =
  "To name the source of a statement, write the hit's handle (for example [[h:3]]) right after the statement, copied exactly: the person sees there a link with the authors, the year and the page. A handle shows where text is, not that it supports your statement.";

const CITE_HOW =
  "Write a hit's handle (for example [[h:3]]) right after the statement it supports, copied exactly. A handle shows where text is, not that it supports your statement. weak: true is a lead, not support. No hits: write the not-found line, do not answer from memory.";

const pageOf = (locator: Locator | undefined): number | undefined => {
  for (const selector of locator?.selectors ?? []) {
    if (selector.type !== "FragmentSelector") continue;
    const found = /(?:^|&)page=([1-9]\d*)/.exec(selector.value);
    if (found?.[1] !== undefined) return Number(found[1]);
  }
  return undefined;
};

/** The page a hit is on: what its locator says, or where the reader of the PDF drew its first line. */
const pageOfHit = (hit: { locator: Locator; regions?: unknown }): number | undefined => {
  const said = pageOf(hit.locator);
  if (said !== undefined) return said;
  const first: unknown = Array.isArray(hit.regions) ? hit.regions[0] : undefined;
  return isRecord(first) && Number.isInteger(first.page) ? Number(first.page) : undefined;
};

const surname = (name: string): string => {
  const comma = name.indexOf(",");
  if (comma > 0) return name.slice(0, comma).trim();
  const parts = name.trim().split(/\s+/);
  return parts[parts.length - 1] ?? name;
};

/** "Okonkwo", "Reyes & Lindqvist", "Okonkwo et al." (+ year), from the library record. */
export function authorsYear(authors: readonly string[], year: number | undefined): string {
  const names = authors.map(surname);
  const who =
    names.length === 0
      ? ""
      : names.length === 1
        ? (names[0] ?? "")
        : names.length === 2
          ? `${names[0]} & ${names[1]}`
          : `${names[0]} et al.`;
  return [who, year === undefined ? "" : String(year)].filter((part) => part !== "").join(" ");
}

/** "§4.1" for a heading that starts with a number, else "§ <heading>". */
const sectionMark = (section: string): string => {
  const number = /^\s*(\d+(?:\.\d+)*)\b/.exec(section)?.[1];
  return number === undefined ? `§ ${section.trim()}` : `§${number}`;
};

export function passageLabel(parts: {
  authors: readonly string[];
  year?: number | undefined;
  title?: string | undefined;
  page?: number | undefined;
  section?: string | undefined;
}): string {
  const who = authorsYear(parts.authors, parts.year);
  return [
    who !== "" ? who : (parts.title ?? "Untitled source"),
    parts.page === undefined ? "" : `p. ${parts.page}`,
    parts.section === undefined || parts.section.trim() === "" ? "" : sectionMark(parts.section),
  ]
    .filter((part) => part !== "")
    .join(" · ");
}

const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
const termsOf = (queries: readonly string[]): string[] => [
  ...new Set(
    queries.flatMap((query) => fold(query).split(/[^\p{L}\p{N}]+/u)).filter((t) => t.length >= 3),
  ),
];

/** The best paragraph of one note file for these terms, as a hit without a handle; nothing when the file is not a note. */
function noteHit(
  file: string,
  name: string,
  terms: readonly string[],
  notePath: string,
): (Omit<GroundedHit, "handle"> & { matched: number }) | undefined {
  let parsed: ReturnType<typeof parseNote>;
  try {
    parsed = parseNote(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
  if (!("note" in parsed)) return undefined;
  const { reference, body } = parsed.note;
  const title = reference.title ?? name.replace(/\.md$/, "");
  const paragraphs = body.split(/\n\s*\n/).filter((p) => p.trim() !== "");
  if (paragraphs.length === 0) paragraphs.push(title);
  let best = { paragraph: (paragraphs[0] ?? title).trim(), matched: 0 };
  for (const paragraph of paragraphs) {
    const folded = fold(`${title} ${paragraph}`);
    const matched = terms.filter((term) => folded.includes(term)).length;
    if (matched > best.matched) best = { paragraph: paragraph.trim(), matched };
  }
  const by = reference.origin.by;
  return {
    kind: "note",
    label: `${by === "agent" ? "Agent-written note" : "Your note"} · ${title}`,
    text: best.paragraph.length > 400 ? `${best.paragraph.slice(0, 399)}…` : best.paragraph,
    score: terms.length === 0 ? 0 : best.matched / terms.length,
    noteId: reference.id,
    notePath,
    by,
    matched: best.matched,
  };
}

/** The passage a library hit becomes: stored text, label from the library record, locator and block. */
function passageOf(
  library: GroundedLibrary,
  hit: {
    sourceId: string;
    textAssetId: string;
    locator: Locator;
    text: string;
    block: { start: number; end: number };
    section: string;
    score: number;
    weak?: boolean;
    signals?: readonly string[];
    degraded?: string;
    tableHead?: string;
    regions?: unknown;
  },
  view: SourceView | undefined,
): Omit<GroundedHit, "handle"> {
  const page = pageOfHit(hit);
  return {
    kind: "passage",
    label: passageLabel({
      authors: view?.authors ?? [],
      year: view?.year,
      title: view?.title,
      page,
      section: hit.section,
    }),
    text: hit.text,
    ...(hit.tableHead === undefined ? {} : { tableHead: hit.tableHead }),
    score: hit.score,
    ...(hit.weak ? { weak: true } : {}),
    ...(hit.signals?.includes("vector") ? { meaning: true } : {}),
    libraryId: library.id,
    sourceId: hit.sourceId,
    qualifiedRef: qualifyRef(library.id, hit.sourceId),
    textAssetId: hit.textAssetId,
    locator: hit.locator,
    block: { start: hit.block.start, end: hit.block.end },
    ...(page === undefined ? {} : { page }),
    ...(hit.section === "" ? {} : { section: hit.section }),
    ...(hit.degraded === "abstract-only" ? { abstractOnly: true } : {}),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Tools whose results a grounded session reads; each is scoped and its hits get handles. */
export const GROUNDED_TOOLS: ReadonlySet<string> = new Set([
  "library_retrieve",
  "library_search_across",
  "library_read",
  "workspace_search",
]);
/** Reading a source in order: nothing is left out for coming from the same one. */
const READS = "library_read";

const sameRoot = (workspace: string, given: string, root: string): boolean =>
  resolve(workspace, given) === resolve(root);

/** Work that would run in another session, which knows nothing of this one's scope. */
const HANDS_OVER: ReadonlySet<string> = new Set(["delegate", "review_panel"]);

/**
 * The scope enforced before a tool runs (`tool_call`). It mutates `input` so the tool searches only the scope, and
 * returns a reason when the call cannot be made inside it. Whatever the agent passed for where to look is replaced.
 */
export function scopeCall(
  port: GroundedPort,
  toolName: string,
  input: Record<string, unknown>,
): { block: true; reason: string } | undefined {
  if (HANDS_OVER.has(toolName))
    return {
      block: true,
      reason:
        "In this session you answer from the selected sources yourself: work handed over would look outside them.",
    };
  if (!GROUNDED_TOOLS.has(toolName)) return undefined;
  const scope = port.scope();
  const places = scope.libraries.map((l) => `${l.name} (${l.root})`).join("; ");
  // Where the project lives is the session's to say, never the call's. A tool that requires it (workspace_search)
  // is given the session's, so a call that left it out, or named another, searches the project and nothing else.
  input.workspace = scope.workspace;
  if (toolName === "workspace_search") {
    const kinds = (
      Array.isArray(input.kinds) ? input.kinds : ["note", "proposal", "claim", "reference"]
    ).filter(
      (kind): kind is string =>
        typeof kind === "string" && (scope.notes !== undefined || kind !== "note"),
    );
    if (kinds.length === 0)
      return {
        block: true,
        reason:
          "The project's notes are not among the sources selected for this session, so they are not searched.",
      };
    input.kinds = kinds;
    return undefined;
  }
  if (scope.libraries.length === 0)
    return {
      block: true,
      reason: "No library is selected as a source for this session, so none is searched.",
    };
  // A model that asks for a few passages misses the one that answers, and then says that the library does not have it.
  if (toolName !== READS && typeof input.limit === "number" && input.limit < DEFAULT_PASSAGES)
    delete input.limit;
  if (toolName === "library_search_across") {
    delete input.registry;
    delete input.projectDir;
    input.libraries = scope.libraries.map((l) => l.id);
    return undefined;
  }
  const given = input.libraryRoot;
  if (typeof given === "string") {
    if (!scope.libraries.some((l) => sameRoot(scope.workspace, given, l.root)))
      return {
        block: true,
        reason: `That library is not among the sources selected for this session, so it is not searched. Selected: ${places}.`,
      };
    return undefined;
  }
  const [only, ...rest] = scope.libraries;
  if (only !== undefined && rest.length === 0) input.libraryRoot = only.root;
  else
    return {
      block: true,
      reason: `Several libraries are selected: pass libraryRoot (one of: ${places}), or use library_search_across to search them all.`,
    };
  return undefined;
}

const textOf = (content: readonly { type: string; text?: string }[]): string =>
  content
    .map((part) => (part.type === "text" && typeof part.text === "string" ? part.text : ""))
    .join("");

/** Diversity (at most K per source) and the per-call cap, in rank order. */
function limited<T extends { key: string }>(hits: readonly T[]): T[] {
  const per = new Map<string, number>();
  const kept: T[] = [];
  for (const hit of hits) {
    const seen = per.get(hit.key) ?? 0;
    if (seen >= MAX_HITS_PER_SOURCE || kept.length >= GROUNDED_RESULT_CAP) continue;
    per.set(hit.key, seen + 1);
    kept.push(hit);
  }
  return kept;
}

/**
 * The result of a scoped tool for the session (`tool_result`): its hits, limited, with handles and what the host
 * needs to show them; everything else the tool returned stays. Absent when the result is not one of a search.
 */
export function annotateResult(
  port: GroundedPort,
  toolName: string,
  input: Record<string, unknown>,
  details: unknown,
  /** The session is not tied to chosen sources: every hit stays, and it is only told how to name them. */
  open = false,
): Record<string, unknown> | undefined {
  if (!GROUNDED_TOOLS.has(toolName) || !isRecord(details) || !Array.isArray(details.hits))
    return undefined;
  const scope = port.scope();
  const searched = {
    libraries: scope.libraries.map((l) => ({ id: l.id, name: l.name })),
    notes: scope.notes !== undefined,
    note: "This session answers only from the sources the person selected; libraries and notes outside them are not searched.",
  };
  const pool: { key: string; hit: Omit<GroundedHit, "handle">; raw: Record<string, unknown> }[] =
    [];
  const unnamed: Record<string, unknown>[] = [];
  if (toolName === "workspace_search") {
    if (scope.notes !== undefined) {
      const terms = termsOf([String(input.query ?? "")]);
      for (const raw of details.hits) {
        if (!isRecord(raw) || raw.kind !== "note" || typeof raw.locator !== "string") continue;
        const name = raw.locator.replace(/^.*\//, "");
        const noteDir = resolve(scope.workspace, raw.locator, "..");
        if (resolve(noteDir) !== resolve(scope.notes.dir)) continue; // a note outside the selected notes
        // A note the project shared is a file of one of the libraries, whichever are selected.
        const file =
          noteFile(scope.workspace, scope.notes.libraries ?? scope.libraries, name)?.file ??
          join(scope.notes.dir, name);
        const hit = noteHit(file, name, terms, raw.locator);
        if (hit !== undefined) pool.push({ key: raw.locator, hit, raw });
      }
    }
  } else {
    const libraries = new Map<
      string,
      { library: GroundedLibrary; views: Map<string, SourceView> }
    >();
    const openLibrary = (library: GroundedLibrary) => {
      let found = libraries.get(library.id);
      if (found === undefined) {
        found = {
          library,
          views: new Map(
            sourceViews(LibraryCatalog.open(library.root), library.id).map((view) => [
              view.sourceId,
              view,
            ]),
          ),
        };
        libraries.set(library.id, found);
      }
      return found;
    };
    for (const raw of details.hits) {
      if (!isRecord(raw) || typeof raw.sourceId !== "string" || !isRecord(raw.locator)) continue;
      const library =
        toolName === "library_search_across"
          ? scope.libraries.find((l) => l.id === raw.libraryId)
          : typeof input.libraryRoot === "string"
            ? scope.libraries.find((l) =>
                sameRoot(scope.workspace, input.libraryRoot as string, l.root),
              )
            : // Without a folder the tool reads the project's only library.
              scope.libraries.length === 1
              ? scope.libraries[0]
              : undefined;
      if (library === undefined) {
        // Not from a selected library: never returned. In a session without chosen sources it is only not named.
        if (open) unnamed.push(raw);
        continue;
      }
      const { views } = openLibrary(library);
      const hit = passageOf(
        library,
        raw as unknown as Parameters<typeof passageOf>[1],
        views.get(raw.sourceId),
      );
      pool.push({ key: `${library.id}/${raw.sourceId}`, hit, raw });
    }
  }
  const hits = (open || toolName === READS ? pool : limited(pool)).map(({ hit, raw }) => {
    const { matched: _matched, ...plain } = hit as typeof hit & { matched?: number };
    const handle = `[[${plain.kind === "note" ? "n" : "h"}:${port.handle()}]]`;
    return { ...raw, ...plain, handle };
  });
  if (open) return { ...details, hits: [...hits, ...unnamed], cite: CITE_OPEN };
  if (toolName === READS) return { ...details, hits, scoped: searched, cite: CITE_HOW };
  return {
    ...details,
    status: hits.length > 0 ? "ok" : "no_evidence",
    hits,
    scoped: searched,
    cite: CITE_HOW,
  };
}

interface ResultEvent {
  toolName: string;
  input: Record<string, unknown>;
  content: { type: string; text?: string }[];
  details?: unknown;
  isError: boolean;
}

/** The part of Pi's extension API this module uses, stated structurally (harness keeps Pi's types out of its source). */
export interface GroundedExtensionHost {
  on(
    event: "tool_call",
    handler: (event: {
      toolName: string;
      input: Record<string, unknown>;
    }) => { block: true; reason: string } | undefined,
  ): void;
  on(
    event: "tool_result",
    handler: (
      event: ResultEvent,
    ) => { content: { type: "text"; text: string }[]; details: unknown } | undefined,
  ): void;
  on(
    event: "before_agent_start",
    handler: (event: { systemPromptOptions: { sections: Record<string, string> } }) => {
      message: { customType: string; content: string; display: boolean };
    },
  ): void;
}

/** What the agent is told each turn: the rule, and the sources it answers from now. */
export function groundedBrief(scope: GroundedScope): string {
  const places = [
    ...scope.libraries.map((l) => `Library ‘${l.name}’ (${l.id}, root ${l.root})`),
    ...(scope.notes ? [scope.notes.label] : []),
  ];
  return `${GROUNDED_BRIEF}\nSources you answer from now: ${places.length > 0 ? places.join("; ") : "none"}.`;
}

/** What only the application needs of a hit: where it is drawn on the page, its place in the index, its scores. */
const FOR_THE_HOST: ReadonlySet<string> = new Set([
  "regions",
  "chunkId",
  "block",
  "extractor",
  "score",
  "lexicalScore",
  "libraryId",
  "qualifiedRef",
]);
/** The result as the model reads it: without what it cannot use, which was half of every search. */
const forModel = (toolName: string, result: Record<string, unknown>): string =>
  JSON.stringify({
    ...result,
    hits: (result.hits as Record<string, unknown>[]).map((hit) =>
      toolName === READS
        ? {
            handle: hit.handle,
            page: hit.page,
            section: hit.section,
            tableHead: hit.tableHead,
            text: hit.text,
          }
        : Object.fromEntries(Object.entries(hit).filter(([key]) => !FOR_THE_HOST.has(key))),
    ),
  });

/** Gives the hits of a search their handles: the host keeps them whole, the model reads what it can use. */
function withHandles(port: GroundedPort, event: ResultEvent, open: boolean) {
  if (event.isError || !GROUNDED_TOOLS.has(event.toolName)) return undefined;
  let details: unknown = event.details;
  if (!isRecord(details) || !Array.isArray(details.hits)) {
    try {
      details = JSON.parse(textOf(event.content));
    } catch {
      return undefined;
    }
  }
  const annotated = annotateResult(port, event.toolName, event.input, details, open);
  return annotated === undefined
    ? undefined
    : {
        content: [{ type: "text" as const, text: forModel(event.toolName, annotated) }],
        details: annotated,
      };
}

/**
 * A session that is not tied to chosen sources: what it finds in the project's libraries gets handles, so that the
 * page can say "Okonkwo et al. 2019, p. 7" and open it there (ADR-0029, amendment of 2026-12-24).
 */
export function citedExtension(port: GroundedPort): (pi: GroundedExtensionHost) => void {
  return (pi) => {
    pi.on("tool_result", (event) =>
      event.toolName === "workspace_search" ? undefined : withHandles(port, event, true),
    );
  };
}

/** The grounded session's scope and handles as a Pi extension factory: hooks only, no tool of its own. */
export function groundedExtension(port: GroundedPort): (pi: GroundedExtensionHost) => void {
  return (pi) => {
    pi.on("tool_call", (event) => scopeCall(port, event.toolName, event.input));
    pi.on("tool_result", (event) => withHandles(port, event, false));
    // The rule is an instruction too; the sources of this turn go only in its message. In the instructions, choosing others
    // would make the provider read the whole conversation again; and a provider bridge may forward only the messages.
    pi.on("before_agent_start", (event) => {
      event.systemPromptOptions.sections.grounded = GROUNDED_BRIEF;
      const brief = groundedBrief(port.scope());
      return { message: { customType: "grounded-brief", content: brief, display: false } };
    });
  };
}
