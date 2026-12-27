/**
 * The file a manuscript is shared with (ADR-0086 decisions 8 to 10), `.kqreview`: one JSON, compressed. A `copy` goes out with
 * the manuscript in it; a `review` comes back with what somebody said of it, and no text of the manuscript but the words
 * they wrote on. Both are files of somebody else: every value is checked here before anything else sees it.
 */
import { extname } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { isSafeRelativePath, layoutRelative, PROPOSAL_LIMITS } from "@kinquiria/core";
import type { TextAnchor } from "@kinquiria/formats";
import { refusal } from "./errors.js";
import { isName } from "./person.js";

/** The most a file may hold once it is open. */
export const MAX_REVIEW_BYTES = 256 * 1024 * 1024;
const MAX_FILES = 2000;
const MAX_ENTRIES = 5000;
const MAX_ANSWERS = 500;
/** What a manuscript is made of: nothing that a computer runs. */
const KINDS = new Set([".tex", ".bib", ".pdf", ".png", ".jpg", ".jpeg", ".eps", ".svg"]);
const COMMENT_KINDS = ["comment", "question", "suggestion", "todo"] as const;
/** The names Windows keeps for devices. */
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const COMMENT_ID = /^C-[0-9a-f-]{8,64}$/;
const ANSWER_ID = /^A-[0-9a-f-]{8,64}$/;
const SUGGESTION_ID = /^P-[0-9a-f-]{8,64}$/;
const COPY_ID = /^K-[0-9a-f-]{8,64}$/;

export interface SharedAnswer {
  readonly id: string;
  /** How who wrote it signs. */
  readonly name: string;
  readonly at: string;
  readonly text: string;
}
/** Where a note was on the PDF it came in. */
export interface PrintedPlace {
  readonly page: number;
  /** The figure or the table, as printed. */
  readonly on?: string;
  /** Its words were struck out. */
  readonly struck?: true;
}
export interface SharedComment extends SharedAnswer {
  readonly path: string;
  readonly about: (typeof COMMENT_KINDS)[number];
  readonly words: string;
  readonly anchor: TextAnchor;
  readonly answers: readonly SharedAnswer[];
}
export interface SharedSuggestion {
  readonly id: string;
  readonly at: string;
  readonly path: string;
  readonly change: {
    readonly quote: string;
    readonly prefix: string;
    readonly suffix: string;
    readonly replacement: string;
  };
  readonly anchor: TextAnchor;
}
interface Header {
  /** The copy this is, or the copy this is the review of. */
  readonly id: string;
  /** How who made it signs. */
  readonly from: string;
  readonly at: string;
}
export interface ReviewCopy extends Header {
  /** What they ask of whoever reads it. */
  readonly ask?: string;
  /** The main file of the manuscript, one of `files`. */
  readonly main: string;
  readonly files: readonly { readonly path: string; readonly bytes: Buffer }[];
  readonly comments: readonly SharedComment[];
}
export interface GivenReview extends Header {
  readonly comments: readonly SharedComment[];
  /** Answers to comments that went in the copy. */
  readonly answers: readonly (SharedAnswer & { readonly to: string })[];
  readonly suggestions: readonly SharedSuggestion[];
}
export type ReviewFile =
  | { readonly kind: "copy"; readonly copy: ReviewCopy }
  | { readonly kind: "review"; readonly review: GivenReview };

const pack = (value: object): Buffer => {
  const json = Buffer.from(JSON.stringify(value));
  if (json.length > MAX_REVIEW_BYTES)
    throw refusal("rejected", "the manuscript and its figures are too large for one file");
  return gzipSync(json);
};
export const packCopy = ({ files, ...copy }: ReviewCopy): Buffer =>
  pack({
    kind: "kinquiria-review-copy",
    schemaVersion: 1,
    ...copy,
    files: files.map(({ path, bytes }) => ({ path, bytes: bytes.toString("base64") })),
  });
export const packReview = (review: GivenReview): Buffer =>
  pack({ kind: "kinquiria-review", schemaVersion: 1, ...review });

class Wrong extends Error {}
const fail = (): never => {
  throw new Wrong();
};
type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : fail();
const list = <T>(value: unknown, most: number, read: (one: Fields) => T): T[] =>
  Array.isArray(value) && value.length <= most ? value.map((one) => read(fields(one))) : fail();
const words = (value: unknown, empty = true): string =>
  typeof value === "string" &&
  (empty || value.trim() !== "") &&
  Buffer.byteLength(value) <= PROPOSAL_LIMITS.maxTextBytes
    ? value
    : fail();
const id = (value: unknown, shape: RegExp): string =>
  typeof value === "string" && shape.test(value) ? value : fail();
const moment = (value: unknown): string =>
  typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value))
    ? new Date(value).toISOString()
    : fail();
const person = (value: unknown): string => (isName(value) && value !== "" ? value : fail());

/** A path of the project: inside it, of a kind a manuscript has, and one every system can write. */
export function canTravel(value: unknown): value is string {
  if (!isSafeRelativePath(value)) return false;
  // A kept figure is in the folder of the application: of all that is there, only the files of that one travel.
  const kept = `${layoutRelative("keptOutputs")}/`;
  const parts = (value.startsWith(kept) ? value.slice(kept.length) : value).split("/");
  return (
    parts.length <= 20 &&
    KINDS.has(extname(value).toLowerCase()) &&
    parts.every(
      (part) =>
        !part.startsWith(".") &&
        !/[. ]$/.test(part) &&
        !/[<>:"|?*\p{Cc}\p{Cf}]/u.test(part) &&
        !DEVICE.test(part),
    )
  );
}
const place = (value: unknown): string => (canTravel(value) ? value : fail());
function anchor(value: unknown): TextAnchor {
  const { exact, prefix, suffix, start } = fields(value);
  return {
    exact: words(exact, false),
    prefix: words(prefix),
    suffix: words(suffix),
    start: Number.isSafeInteger(start) && (start as number) >= 0 ? (start as number) : fail(),
  };
}
const answer = (one: Fields): SharedAnswer => ({
  id: id(one.id, ANSWER_ID),
  name: person(one.name),
  at: moment(one.at),
  text: words(one.text, false),
});
const comment = (one: Fields): SharedComment => ({
  id: id(one.id, COMMENT_ID),
  name: person(one.name),
  at: moment(one.at),
  // Words that are marked and nothing more.
  text: words(one.text),
  path: place(one.path),
  about: COMMENT_KINDS.find((kind) => kind === one.about) ?? fail(),
  words: words(one.words),
  anchor: anchor(one.anchor),
  answers: list(one.answers, MAX_ANSWERS, answer),
});
function suggestion(one: Fields): SharedSuggestion {
  const change = fields(one.change);
  return {
    id: id(one.id, SUGGESTION_ID),
    at: moment(one.at),
    path: place(one.path),
    change: {
      quote: words(change.quote, false),
      prefix: words(change.prefix),
      suffix: words(change.suffix),
      replacement: words(change.replacement),
    },
    anchor: anchor(one.anchor),
  };
}
/** Each is there once: a second one with its id would take its place. */
function once<T>(all: readonly T[], key: (one: T) => string): readonly T[] {
  return new Set(all.map(key)).size === all.length ? all : fail();
}

function copyOf(value: Fields, header: Header): ReviewCopy {
  const files = once(
    list(value.files, MAX_FILES, (one) => ({
      path: place(one.path),
      bytes: Buffer.from(typeof one.bytes === "string" ? one.bytes : fail(), "base64"),
    })),
    // Some systems do not tell capitals apart.
    ({ path }) => path.normalize("NFC").toLowerCase(),
  );
  const main = place(value.main);
  if (!files.some(({ path }) => path === main)) fail();
  return {
    ...header,
    ...(value.ask === undefined ? {} : { ask: words(value.ask, false) }),
    main,
    files,
    comments: once(list(value.comments, MAX_ENTRIES, comment), (one) => one.id),
  };
}

/** What the file holds. One that is broken, of a later version or of something else is refused, whole. */
export function readReviewFile(bytes: Buffer, most = MAX_REVIEW_BYTES): ReviewFile {
  let value: Fields;
  try {
    value = fields(JSON.parse(gunzipSync(bytes, { maxOutputLength: most }).toString("utf8")));
  } catch {
    throw refusal("rejected", "this is not a review file, or it is damaged");
  }
  const kind = value.kind;
  if (kind !== "kinquiria-review-copy" && kind !== "kinquiria-review")
    throw refusal("rejected", "this is not a review file, or it is damaged");
  if (value.schemaVersion !== 1)
    throw refusal("rejected", "this review file was made by a later version of the application");
  try {
    const header = {
      id: id(value.id, COPY_ID),
      from: person(value.from),
      at: moment(value.at),
    };
    if (kind === "kinquiria-review-copy") return { kind: "copy", copy: copyOf(value, header) };
    return {
      kind: "review",
      review: {
        ...header,
        comments: once(list(value.comments, MAX_ENTRIES, comment), (one) => one.id),
        answers: once(
          list(value.answers, MAX_ENTRIES, (one) => ({
            ...answer(one),
            to: id(one.to, COMMENT_ID),
          })),
          (one) => one.id,
        ),
        suggestions: once(list(value.suggestions, MAX_ENTRIES, suggestion), (one) => one.id),
      },
    };
  } catch (error) {
    if (!(error instanceof Wrong)) throw error;
    throw refusal("rejected", "this review file is damaged: something in it is not valid");
  }
}
