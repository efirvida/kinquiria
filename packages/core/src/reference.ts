/**
 * References — ADR-0063.
 *
 * A note and a reference are one model (the owner, 2026-11-04): a note is a typed pointer to content,
 * owned by the project (a passage of a library source, a kept figure or table, a notebook cell, an agent's
 * answer, a project file, a link, or nothing but its own words), with the person's words as its body. It
 * is a reference when a manuscript cites it; nothing is stored for that. Each one is a Markdown file under
 * the project's `notes/`, the reference in its front matter. This module defines the shape, checks it,
 * writes and reads the file's text, and says when two point at the same thing. It does no I/O: the store,
 * the resolvers and the renderers are adapters elsewhere (ADR-0063 decision 9).
 */

import type { ValidationProblem } from "./events.js";
import { isNonEmptyString, isNonNegativeInteger, isPlainObject } from "./guards.js";
import { type Locator, type Selector, type TextQuoteSelector, validateLocator } from "./locator.js";

/** The proposed first set of types (ADR-0063 decision 3). The set is data and may grow. */
export const REFERENCE_TYPES = [
  "source-passage",
  "figure",
  "table",
  "cell",
  "answer",
  "file",
  "link",
  "note",
] as const;
export type ReferenceType = (typeof REFERENCE_TYPES)[number];

/** Rectangles of a passage as drawn on its page: PDF points at scale 1, top-left origin, one per line. */
export type Rect = readonly [x: number, y: number, width: number, height: number];

/** A passage or a page of a library source, or of a document that is a project file. */
export interface SourcePassageAnchor {
  /** Exactly one: the qualified id of the library source (ADR-0009), or the project path of the file. */
  readonly target: { readonly source?: string; readonly file?: string };
  /** ADR-0006: a structural address into the exact bytes read, with the quote as evidence. */
  readonly locator: Locator;
  readonly rects?: readonly Rect[];
}

/** A figure or a table kept as an artifact (ADR-0062 decision 7), and where it came from. */
export interface ArtifactAnchor {
  /** Project path, in the folder of the kept files. */
  readonly artifact: string;
  /** `sha256:` of the kept bytes: what the reference is, wherever the file sits. */
  readonly hash: string;
  readonly notebook?: string;
  readonly cell?: string;
  /** The script whose run made it (ADR-0073); `run` is then the number of that run in the project's record. */
  readonly script?: string;
  /** The chart file it was read from (ADR-0082): its numbers are an estimate, never the authors' own. */
  readonly chart?: string;
  /** The figure of several panels it was made from (ADR-0088). */
  readonly composed?: string;
  /** The file of the project it is a copy of, as that file was when it went into a manuscript. */
  readonly file?: string;
  readonly run?: number;
  /** 0-based index of the output in its cell. */
  readonly output?: number;
}

export interface CellAnchor {
  readonly notebook: string;
  /** The cell's id in the notebook. */
  readonly cell: string;
  readonly run?: number;
}

/** A turn of a conversation with the agent, or a quote from it. Never evidence (ADR-0063 decision 3). */
export interface AnswerAnchor {
  readonly session: string;
  readonly turn: string;
  readonly quote?: TextQuoteSelector;
}

/** A project file, whole or a part of it addressed by RFC fragments (CSV rows, text lines, JSON Pointer). */
export interface FileAnchor {
  readonly path: string;
  readonly hash?: string;
  readonly selectors?: readonly Selector[];
}

export interface LinkAnchor {
  readonly url: string;
}

/** A free note: it points at nothing but its own words. */
export type NoteAnchor = Readonly<Record<string, never>>;

/**
 * Who made a note, for which project, and where in the app (ADR-0063, the owner's 2026-11-04 rule: whoever
 * published a note is responsible for it). The actor has the shape every library record already uses
 * (`{ id, session? }`; a person is `human:<name>` today). With one user per installation nothing checks it
 * yet; with several, the same fields say who may change a note, and no file has to be rewritten.
 */
export interface Origin {
  readonly by: "person" | "agent";
  /** Who answers for the note: the person, or the agent and the session it worked in. */
  readonly actor: { readonly id: string; readonly session?: string };
  /** The `project.id` of `project.yaml` of the project it was made in; its owner when it is made public. */
  readonly project: string;
  /** The part of the app it was made in. */
  readonly from: string;
}

interface Base<T extends ReferenceType, A> {
  /** `R-` and eight lower-case hex digits. */
  readonly id: string;
  readonly type: T;
  /** ISO 8601. */
  readonly created: string;
  /** Who made it, and in which part of the app. */
  readonly origin: Origin;
  readonly title?: string;
  /** The person's own tags (ADR-0030); vocabulary tags are written by their id. */
  readonly tags?: readonly string[];
  /** ISO 8601, when the words or the tags last changed. */
  readonly updated?: string;
  /** How the note is drawn where it was made (a PDF highlight's colour and mark); never part of its identity. */
  readonly view?: { readonly color?: string; readonly mark?: "highlight" | "note" };
  readonly anchor: A;
}

export type Reference =
  | Base<"source-passage", SourcePassageAnchor>
  | Base<"figure" | "table", ArtifactAnchor>
  | Base<"cell", CellAnchor>
  | Base<"answer", AnswerAnchor>
  | Base<"file", FileAnchor>
  | Base<"link", LinkAnchor>
  | Base<"note", NoteAnchor>;

/** A note file: the reference, and the person's words below it. */
export interface Note {
  readonly reference: Reference;
  readonly body: string;
}

const ID = /^R-[0-9a-f]{8}$/;
const HASH = /^sha256:[0-9a-f]{64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export const isReferenceId = (value: unknown): value is string =>
  typeof value === "string" && ID.test(value);

/** A relative POSIX path that stays inside the project. */
function isProjectPath(value: unknown): value is string {
  if (!isNonEmptyString(value) || value.startsWith("/") || value.includes("\\")) return false;
  return value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Files whose text is words; a file with no ending too. The rest are programs and data. */
const PROSE = /(?:^|\/)[^./]*$|\.(?:md|markdown|txt|tex|rst|pdf|docx|html?)$/i;

/**
 * What a manuscript may print of a note besides the person's words (ADR-0063 decision 4): what it quotes, and the address
 * of a link. Nothing for what has a rendering of its own: a figure, a table, an answer, and a passage of a source, which
 * is cited.
 */
export function printedOf(
  reference: Reference,
): { readonly quote?: string; readonly code?: true; readonly url?: string } | undefined {
  const quoted = (path: string, selectors: readonly Selector[] = []) => {
    const exact = selectors.find((one) => one.type === "TextQuoteSelector")?.exact ?? "";
    if (exact.trim() === "") return {};
    // The lines of a program, and where each begins, say something: they are not joined.
    return PROSE.test(path)
      ? { quote: exact.trim() }
      : { quote: exact.replace(/^(?:[ \t]*\n)+|\s+$/g, ""), code: true as const };
  };
  switch (reference.type) {
    case "note":
    case "cell":
      return {};
    case "file":
      return quoted(reference.anchor.path, reference.anchor.selectors);
    case "link":
      return { url: reference.anchor.url };
    case "source-passage":
      return reference.anchor.target.file === undefined
        ? undefined
        : quoted(reference.anchor.target.file, reference.anchor.locator.selectors);
    default:
      return undefined;
  }
}

type Check = (anchor: Record<string, unknown>, at: string, problems: ValidationProblem[]) => void;

const need = (ok: boolean, path: string, message: string, problems: ValidationProblem[]): void => {
  if (!ok) problems.push({ path, message });
};

const optional = (value: unknown, ok: (v: unknown) => boolean) => value === undefined || ok(value);

/** Locator problems, re-rooted under the anchor. */
function locatorProblems(value: unknown, at: string, problems: ValidationProblem[]): void {
  for (const p of validateLocator(value)) problems.push({ ...p, path: at + p.path.slice(1) });
}

const checkArtifact: Check = (a, at, problems) => {
  need(isProjectPath(a.artifact), `${at}.artifact`, "must be a project path", problems);
  need(
    typeof a.hash === "string" && HASH.test(a.hash),
    `${at}.hash`,
    "must be sha256: and 64 hex digits",
    problems,
  );
  need(
    optional(a.notebook, isProjectPath),
    `${at}.notebook`,
    "must be a project path when present",
    problems,
  );
  need(
    optional(a.cell, isNonEmptyString),
    `${at}.cell`,
    "must be a cell id when present",
    problems,
  );
  need(
    optional(a.script, isProjectPath),
    `${at}.script`,
    "must be a project path when present",
    problems,
  );
  need(
    optional(a.chart, isProjectPath),
    `${at}.chart`,
    "must be a project path when present",
    problems,
  );
  need(
    optional(a.composed, isProjectPath),
    `${at}.composed`,
    "must be a project path when present",
    problems,
  );
  need(
    optional(a.file, isProjectPath),
    `${at}.file`,
    "must be a project path when present",
    problems,
  );
  need(
    optional(a.run, isNonNegativeInteger),
    `${at}.run`,
    "must be a non-negative integer when present",
    problems,
  );
  need(
    optional(a.output, isNonNegativeInteger),
    `${at}.output`,
    "must be a non-negative integer when present",
    problems,
  );
};

/** How each type's anchor is checked (ADR-0063 decision 8). */
const ANCHOR_CHECKS: Readonly<Record<ReferenceType, Check>> = {
  "source-passage": (a, at, problems) => {
    const t = a.target;
    const source = isPlainObject(t) && isNonEmptyString(t.source);
    const file = isPlainObject(t) && isProjectPath(t.file);
    need(
      isPlainObject(t) &&
        source !== file &&
        optional(t.source, isNonEmptyString) &&
        optional(t.file, isProjectPath),
      `${at}.target`,
      "must name exactly one of a library source or a project file",
      problems,
    );
    locatorProblems(a.locator, `${at}.locator`, problems);
    need(
      optional(
        a.rects,
        (rects) =>
          Array.isArray(rects) &&
          rects.every(
            (r) => Array.isArray(r) && r.length === 4 && r.every((n) => Number.isFinite(n)),
          ),
      ),
      `${at}.rects`,
      "must be rectangles of four numbers when present",
      problems,
    );
  },
  figure: checkArtifact,
  table: checkArtifact,
  cell: (a, at, problems) => {
    need(isProjectPath(a.notebook), `${at}.notebook`, "must be a project path", problems);
    need(isNonEmptyString(a.cell), `${at}.cell`, "must be a cell id", problems);
    need(
      optional(a.run, isNonNegativeInteger),
      `${at}.run`,
      "must be a non-negative integer when present",
      problems,
    );
  },
  answer: (a, at, problems) => {
    need(isNonEmptyString(a.session), `${at}.session`, "must name the conversation", problems);
    need(isNonEmptyString(a.turn), `${at}.turn`, "must name the turn", problems);
    need(
      optional(
        a.quote,
        (q) => isPlainObject(q) && q.type === "TextQuoteSelector" && isNonEmptyString(q.exact),
      ),
      `${at}.quote`,
      "must be a text quote when present",
      problems,
    );
  },
  file: (a, at, problems) => {
    need(isProjectPath(a.path), `${at}.path`, "must be a project path", problems);
    need(
      optional(a.hash, (h) => typeof h === "string" && HASH.test(h)),
      `${at}.hash`,
      "must be sha256: and 64 hex digits when present",
      problems,
    );
    if (a.selectors !== undefined)
      locatorProblems({ assetId: "-", selectors: a.selectors }, at, problems);
  },
  link: (a, at, problems) => {
    need(isHttpUrl(a.url), `${at}.url`, "must be an http or https URL", problems);
  },
  note: (a, at, problems) => {
    need(Object.keys(a).length === 0, at, "must be empty: a free note points at nothing", problems);
  },
};

/** Whether `value` is a well-formed reference; whether its anchor still resolves is a resolver's question. */
export function validateReference(value: unknown): readonly ValidationProblem[] {
  if (!isPlainObject(value)) return [{ path: "$", message: "reference must be an object" }];
  const problems: ValidationProblem[] = [];
  need(isReferenceId(value.id), "$.id", "must be R- and eight lower-case hex digits", problems);
  const typed = (REFERENCE_TYPES as readonly unknown[]).includes(value.type);
  need(typed, "$.type", `must be one of ${REFERENCE_TYPES.join(", ")}`, problems);
  need(
    typeof value.created === "string" &&
      ISO.test(value.created) &&
      !Number.isNaN(Date.parse(value.created)),
    "$.created",
    "must be an ISO 8601 date and time",
    problems,
  );
  const origin = value.origin;
  if (!isPlainObject(origin))
    problems.push({ path: "$.origin", message: "must say who made it and where" });
  else {
    need(
      origin.by === "person" || origin.by === "agent",
      "$.origin.by",
      "must be person or agent",
      problems,
    );
    need(isNonEmptyString(origin.from), "$.origin.from", "must name the part of the app", problems);
    const actor = origin.actor;
    need(
      isPlainObject(actor) &&
        isNonEmptyString(actor.id) &&
        optional(actor.session, isNonEmptyString) &&
        Object.keys(actor).every((k) => k === "id" || k === "session"),
      "$.origin.actor",
      "must be { id, session? }: who answers for the note",
      problems,
    );
    need(
      isNonEmptyString(origin.project),
      "$.origin.project",
      "must be the project's id",
      problems,
    );
  }
  need(
    optional(value.title, (t) => typeof t === "string"),
    "$.title",
    "must be text when present",
    problems,
  );
  need(
    optional(value.tags, (t) => Array.isArray(t) && t.every(isNonEmptyString)),
    "$.tags",
    "must be a list of tags when present",
    problems,
  );
  need(
    optional(
      value.updated,
      (u) => typeof u === "string" && ISO.test(u) && !Number.isNaN(Date.parse(u)),
    ),
    "$.updated",
    "must be an ISO 8601 date and time when present",
    problems,
  );
  need(
    optional(
      value.view,
      (v) =>
        isPlainObject(v) &&
        optional(v.color, isNonEmptyString) &&
        optional(v.mark, (m) => m === "highlight" || m === "note") &&
        Object.keys(v).every((k) => k === "color" || k === "mark"),
    ),
    "$.view",
    "must hold only a colour and a mark (highlight or note) when present",
    problems,
  );
  if (!isPlainObject(value.anchor))
    problems.push({ path: "$.anchor", message: "must be an object" });
  else if (typed) ANCHOR_CHECKS[value.type as ReferenceType](value.anchor, "$.anchor", problems);
  return problems;
}

/** Keys sorted at every level, so equal values give equal text. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => [key, canonical(value[key])]),
  );
}

const TOP = [
  "id",
  "type",
  "title",
  "tags",
  "created",
  "updated",
  "origin",
  "view",
  "anchor",
] as const;
/** Written bare: they never hold a colon-led ambiguity, and readers of plain front matter see them as text. */
const BARE = new Set<string>(["id", "type", "created", "updated"]);

/**
 * The note file's text: front matter with one key per line in a fixed order (the bare scalars as text,
 * everything else as JSON, which is YAML flow), then the body. Equal notes give equal text.
 */
export function formatNote(note: Note): string {
  const record = note.reference as unknown as Record<string, unknown>;
  const head = TOP.filter((key) => record[key] !== undefined).map((key) =>
    BARE.has(key)
      ? `${key}: ${String(record[key])}`
      : `${key}: ${JSON.stringify(canonical(record[key]))}`,
  );
  const body = note.body.trim();
  return ["---", ...head, "---", "", ...(body === "" ? [] : [body, ""])].join("\n");
}

/** A note file read back, or why it is not one (a Markdown file with no reference in it is not). */
export function parseNote(
  text: string,
): { readonly note: Note } | { readonly problems: readonly ValidationProblem[] } {
  const found = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (found === null) return { problems: [{ path: "$", message: "has no front matter" }] };
  const value: Record<string, unknown> = {};
  for (const line of (found[1] ?? "").split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at <= 0) continue;
    const key = line.slice(0, at).trim();
    const raw = line.slice(at + 1).trim();
    if (BARE.has(key)) value[key] = raw;
    else if ((TOP as readonly string[]).includes(key)) {
      try {
        value[key] = JSON.parse(raw);
      } catch {
        return { problems: [{ path: `$.${key}`, message: "is not JSON" }] };
      }
    }
  }
  const problems = validateReference(value);
  if (problems.length > 0) return { problems };
  return { note: { reference: value as unknown as Reference, body: (found[2] ?? "").trim() } };
}

const words = (text: string) => text.replace(/\s+/g, " ").trim();

const fragments = (selectors: readonly Selector[] | undefined) =>
  (selectors ?? [])
    .filter((s) => s.type === "FragmentSelector")
    .map((s) => `${s.conformsTo}#${s.value}`)
    .sort();

const quote = (selectors: readonly Selector[] | undefined) => {
  const q = (selectors ?? []).find((s): s is TextQuoteSelector => s.type === "TextQuoteSelector");
  return q === undefined ? undefined : words(q.exact);
};

const plainUrl = (value: string) => {
  const url = new URL(value);
  url.hash = "";
  return url.href;
};

/**
 * What the reference points at, and nothing else (ADR-0063 decision 13): the same text for the same anchor
 * whoever made it, when, under which id or title, in which project. Hash it to get the fingerprint that
 * lets two projects recognise one reference. A free note has no anchor and is only itself. Rectangles, runs and file locations are where a thing was
 * seen, not what it is, and are left out.
 */
export function referenceIdentity(reference: Reference): string {
  const what = ((): unknown => {
    switch (reference.type) {
      case "source-passage": {
        const a = reference.anchor;
        return {
          target: a.target,
          asset: a.locator.assetId,
          fragments: fragments(a.locator.selectors),
          quote: quote(a.locator.selectors),
        };
      }
      case "figure":
      case "table":
        return { hash: reference.anchor.hash };
      case "cell":
        return { notebook: reference.anchor.notebook, cell: reference.anchor.cell };
      case "answer": {
        const a = reference.anchor;
        return {
          session: a.session,
          turn: a.turn,
          quote: a.quote === undefined ? undefined : words(a.quote.exact),
        };
      }
      case "file": {
        const a = reference.anchor;
        return { path: a.path, hash: a.hash, fragments: fragments(a.selectors) };
      }
      case "link":
        return { url: plainUrl(reference.anchor.url) };
      case "note":
        // A free note is its own content: two of them are never the same reference.
        return { id: reference.id };
    }
  })();
  return JSON.stringify(canonical([reference.type, what]));
}
