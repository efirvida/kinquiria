/**
 * References — ADR-0063.
 *
 * A reference is a typed pointer to content, owned by the project: a passage of a library source, a kept
 * figure or table, a notebook cell, an agent's answer, a project file, a link. A note is always made on one,
 * and a manuscript may cite it or not. Each reference is one JSON file, `references/R-<id>.json`, in the
 * project; this module defines its shape, checks it, writes and reads its text, and says when two
 * references point at the same thing. It does no I/O: the store, the resolvers and the renderers are
 * adapters elsewhere (ADR-0063 decision 9).
 */

import type { ValidationProblem } from "./events.js";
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
  /** Project path, under `artifacts/`. */
  readonly artifact: string;
  /** `sha256:` of the kept bytes: what the reference is, wherever the file sits. */
  readonly hash: string;
  readonly notebook?: string;
  readonly cell?: string;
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

interface Base<T extends ReferenceType, A> {
  /** `R-` and eight lower-case hex digits. */
  readonly id: string;
  readonly type: T;
  /** ISO 8601. */
  readonly created: string;
  /** Who made it, and in which part of the app. */
  readonly origin: { readonly by: "person" | "agent"; readonly from: string };
  readonly title?: string;
  readonly anchor: A;
}

export type Reference =
  | Base<"source-passage", SourcePassageAnchor>
  | Base<"figure" | "table", ArtifactAnchor>
  | Base<"cell", CellAnchor>
  | Base<"answer", AnswerAnchor>
  | Base<"file", FileAnchor>
  | Base<"link", LinkAnchor>;

const ID = /^R-[0-9a-f]{8}$/;
const HASH = /^sha256:[0-9a-f]{64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export const isReferenceId = (value: unknown): value is string =>
  typeof value === "string" && ID.test(value);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** A relative POSIX path that stays inside the project. */
function isProjectPath(value: unknown): value is string {
  if (!isNonEmptyString(value) || value.startsWith("/") || value.includes("\\")) return false;
  return value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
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
  }
  need(
    optional(value.title, (t) => typeof t === "string"),
    "$.title",
    "must be text when present",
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

const TOP = ["id", "type", "title", "created", "origin", "anchor"] as const;

/** The file's text: the top keys in a fixed order, the rest sorted, two-space indent, a final newline. */
export function formatReference(reference: Reference): string {
  const record = reference as unknown as Record<string, unknown>;
  const ordered = Object.fromEntries(
    TOP.filter((key) => record[key] !== undefined).map((key) => [key, canonical(record[key])]),
  );
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

export function parseReference(
  text: string,
): { readonly reference: Reference } | { readonly problems: readonly ValidationProblem[] } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { problems: [{ path: "$", message: "is not JSON" }] };
  }
  const problems = validateReference(value);
  return problems.length > 0 ? { problems } : { reference: value as Reference };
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
 * lets two projects recognise one reference. Rectangles, runs and file locations are where a thing was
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
    }
  })();
  return JSON.stringify(canonical([reference.type, what]));
}
