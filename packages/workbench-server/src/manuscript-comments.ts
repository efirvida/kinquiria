/**
 * The comments on the manuscripts (ADR-0034, amendment of 2026-12-24): one JSON file for each conversation in the
 * application's folder, written whole. The words a comment is on are found in the text by its anchor; the `.tex` holds nothing.
 */
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { anchorOf, placesIn, type TextAnchor } from "@kinquiria/formats";
import { MethodError } from "./errors.js";
import type { Methods } from "./methods.js";
import { guestActor, isGuest, type Signer } from "./person.js";
import type { PrintedPlace, SharedAnswer, SharedComment } from "./review-file.js";

type Row = Methods["manuscript.comments"]["result"]["comments"][number];
type Params<M extends keyof Methods> = Methods[M]["params"];

interface Said {
  readonly by: string;
  /** How they signed then; not there while they had given no name. */
  readonly name?: string;
  readonly at: string;
}
interface CommentRecord extends Said {
  readonly schemaVersion: 1;
  readonly kind: "manuscript-comment";
  readonly id: string;
  readonly path: string;
  readonly anchor: TextAnchor;
  /** The words it was made on, as they were then. */
  readonly words: string;
  readonly about: Row["kind"];
  readonly text: string;
  readonly answers: readonly (Said & { readonly id: string; readonly text: string })[];
  readonly resolved?: Said;
  /** It was written on a PDF: where, for one that has no place in the text. */
  readonly printed?: PrintedPlace;
}

/** What came in a file, as it is kept: its author is a guest, whatever name they sign with. */
const guest = ({ name, at }: SharedAnswer): Said => ({ by: guestActor(name), name, at });
const answerOf = (one: SharedAnswer) => ({ id: one.id, ...guest(one), text: one.text });
const recordOf = (
  one: SharedComment & { readonly printed?: PrintedPlace },
  path: string,
): CommentRecord => ({
  schemaVersion: 1,
  kind: "manuscript-comment",
  id: one.id,
  path,
  ...guest(one),
  about: one.about,
  words: one.words,
  text: one.text,
  anchor: one.anchor,
  answers: one.answers.map(answerOf),
  ...(one.printed === undefined ? {} : { printed: one.printed }),
});
/** The files of the comments that came with a copy, for the project that is made of it. */
export const commentFiles = (comments: readonly SharedComment[]) =>
  comments.map((one) => ({
    name: `${one.id}.json`,
    text: `${JSON.stringify(recordOf(one, one.path), null, 2)}\n`,
  }));

export function createManuscriptComments(options: {
  readonly projectDir: string;
  readonly signer: Signer;
  readonly now: () => Date;
  /** The text of a project file as it is on disk; nothing when it cannot be read. */
  readonly textOf: (path: string) => string | undefined;
  readonly changed: (path: string) => void;
}) {
  const folder = () => layoutPath(options.projectDir, "comments");
  const fileOf = (id: string) => join(folder(), `${id}.json`);

  /** A file that is not a comment is left alone and not shown. */
  function load(name: string): CommentRecord | undefined {
    try {
      const value = JSON.parse(readFileSync(join(folder(), name), "utf8")) as CommentRecord;
      const { anchor } = value;
      return value.kind === "manuscript-comment" &&
        value.schemaVersion === 1 &&
        `${value.id}.json` === name &&
        [value.path, value.by, value.at, value.text, value.words].every(
          (v) => typeof v === "string",
        ) &&
        [anchor.exact, anchor.prefix, anchor.suffix].every((v) => typeof v === "string") &&
        Number.isInteger(anchor.start) &&
        Array.isArray(value.answers)
        ? value
        : undefined;
    } catch {
      return undefined;
    }
  }
  const all = (): CommentRecord[] =>
    existsSync(folder())
      ? readdirSync(folder())
          .filter((name) => name.endsWith(".json"))
          .flatMap((name) => load(name) ?? [])
      : [];

  function write(record: CommentRecord): void {
    mkdirSync(folder(), { recursive: true });
    const temporary = join(folder(), `.${record.id}.${randomUUID()}.tmp`);
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx" });
    renameSync(temporary, fileOf(record.id));
  }

  function one(id: string): CommentRecord {
    const record = /^C-[0-9a-f-]+$/.test(id) ? load(`${id}.json`) : undefined;
    if (record === undefined)
      throw new MethodError("not_found", "this comment is not there any more");
    return record;
  }
  const { signer } = options;
  const said = (): Said => {
    const name = signer.signed();
    return {
      by: signer.person(),
      ...(name === undefined ? {} : { name }),
      at: options.now().toISOString(),
    };
  };
  /** A note of a PDF that has no words of the text yet. */
  const placed = ({ anchor }: CommentRecord): boolean => anchor.exact !== "";
  const save = (record: CommentRecord): void => {
    write(record);
    options.changed(record.path);
  };

  const who = ({ by, name, at }: Said) => ({
    by: signer.nameOf(by, name),
    at,
    ...(by === signer.person() ? { byYou: true as const } : {}),
  });
  const rowOf = (record: CommentRecord): Row => ({
    id: record.id,
    path: record.path,
    kind: record.about,
    ...who(record),
    ...(isGuest(record.by) ? { guest: true as const } : {}),
    text: record.text,
    words: record.words,
    ...(record.printed === undefined ? {} : { printed: record.printed }),
    anchor: record.anchor,
    answers: record.answers.map((answer) => ({ id: answer.id, text: answer.text, ...who(answer) })),
    ...(record.resolved === undefined ? {} : { resolved: who(record.resolved) }),
  });

  /**
   * The comments of a file that is not there any more follow it when all their words are, unchanged, in this one: it was
   * renamed outside the application.
   */
  function adopt(path: string, records: readonly CommentRecord[]): boolean {
    const gone = new Map<string, CommentRecord[]>();
    for (const record of records)
      if (record.path !== path && placed(record) && options.textOf(record.path) === undefined)
        gone.set(record.path, [...(gone.get(record.path) ?? []), record]);
    if (gone.size === 0) return false;
    const text = options.textOf(path);
    if (text === undefined) return false;
    const find = placesIn(text);
    let adopted = false;
    for (const group of gone.values()) {
      if (!group.every((record) => find(record.anchor)?.same === true)) continue;
      for (const record of group) write({ ...record, path });
      adopted = true;
    }
    return adopted;
  }

  const shared = ({ id, text, ...by }: Said & { id: string; text: string }): SharedAnswer => ({
    id,
    name: signer.nameOf(by.by, by.name),
    at: by.at,
    text,
  });
  const sharedComment = (
    record: CommentRecord,
    answers: CommentRecord["answers"],
  ): SharedComment => ({
    ...shared(record),
    path: record.path,
    about: record.about,
    words: record.words,
    anchor: record.anchor,
    answers: answers.map(shared),
  });

  return {
    /** The open comments of these files with their answers, for a copy that goes out. */
    open: (paths: readonly string[]): SharedComment[] =>
      all()
        .filter(
          (record) =>
            record.resolved === undefined && paths.includes(record.path) && placed(record),
        )
        .map((record) => sharedComment(record, record.answers)),
    /** What the person at the keyboard wrote on these files: their comments, and their answers to those of others. */
    own(paths: readonly string[]) {
      const you = signer.person();
      const records = all().filter(({ path }) => paths.includes(path));
      const mine = ({ answers }: CommentRecord) => answers.filter(({ by }) => by === you);
      return {
        comments: records
          .filter(({ by }) => by === you)
          .map((record) => sharedComment(record, mine(record))),
        answers: records
          .filter(({ by }) => by !== you)
          .flatMap((record) => mine(record).map((one) => ({ ...shared(one), to: record.id }))),
      };
    },
    known: (): ReadonlySet<string> => new Set(all().map(({ id }) => id)),
    /** Adds what came back, by its id: how many comments and answers were not here. An answer to a comment that is gone is left out. */
    join(
      comments: readonly (SharedComment & { readonly printed?: PrintedPlace })[],
      answers: readonly (SharedAnswer & { readonly to: string })[],
      pathOf: (path: string) => string,
    ): number {
      let added = 0;
      const withAnswers = (record: CommentRecord, more: readonly SharedAnswer[]) => {
        const known = new Set(record.answers.map(({ id }) => id));
        const fresh = more.filter(({ id }) => !known.has(id));
        if (fresh.length === 0) return;
        added += fresh.length;
        const all = [...record.answers, ...fresh.map(answerOf)];
        save({ ...record, answers: all.sort((a, b) => a.at.localeCompare(b.at)) });
      };
      for (const one of comments) {
        const there = load(`${one.id}.json`);
        if (there !== undefined) withAnswers(there, one.answers);
        else {
          save(recordOf(one, pathOf(one.path)));
          added += 1 + one.answers.length;
        }
      }
      for (const one of answers) {
        const there = load(`${one.to}.json`);
        if (there !== undefined) withAnswers(there, [one]);
      }
      return added;
    },
    list(path: string): Row[] {
      const records = all();
      return (adopt(path, records) ? all() : records)
        .filter((record) => record.path === path)
        .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
        .map(rowOf);
    },
    add({ path, anchor, kind, text }: Params<"manuscript.comment">): { id: string } {
      const record: CommentRecord = {
        schemaVersion: 1,
        kind: "manuscript-comment",
        id: `C-${randomUUID()}`,
        path,
        ...said(),
        about: kind,
        words: anchor.exact,
        text: text.trim(),
        anchor,
        answers: [],
      };
      save(record);
      return { id: record.id };
    },
    reply({ commentId, text }: Params<"manuscript.comment.reply">): { id: string } {
      const record = one(commentId);
      const answer = { id: `A-${randomUUID()}`, ...said(), text: text.trim() };
      save({ ...record, answers: [...record.answers, answer] });
      return { id: answer.id };
    },
    resolve({ commentId, resolved }: Params<"manuscript.comment.resolve">): void {
      const { resolved: _before, ...record } = one(commentId);
      save(resolved ? { ...record, resolved: said() } : record);
    },
    place({ commentId, anchor }: Params<"manuscript.comment.place">): void {
      save({ ...one(commentId), anchor, words: anchor.exact });
    },
    remove({ commentId, answerId }: Params<"manuscript.comment.delete">): void {
      const record = one(commentId);
      const you = signer.person();
      if (answerId !== undefined) {
        const answer = record.answers.find((candidate) => candidate.id === answerId);
        if (answer === undefined)
          throw new MethodError("not_found", "this answer is not there any more");
        if (answer.by !== you) throw new MethodError("rejected", "only who wrote it deletes it");
        save({ ...record, answers: record.answers.filter((candidate) => candidate !== answer) });
        return;
      }
      if (record.by !== you) throw new MethodError("rejected", "only who wrote it deletes it");
      if (record.answers.some((answer) => answer.by !== you))
        throw new MethodError("rejected", "others answered it; it can be resolved");
      rmSync(fileOf(record.id), { force: true });
      options.changed(record.path);
    },
    /** These files changed: the anchors that still find their place are made again on the text there is now. */
    follow(paths: readonly string[]): void {
      const records = all().filter((record) => paths.includes(record.path));
      for (const path of new Set(records.map((record) => record.path))) {
        const text = options.textOf(path);
        if (text === undefined) continue;
        const find = placesIn(text);
        for (const record of records) {
          const place = record.path === path ? find(record.anchor) : undefined;
          if (place === undefined) continue;
          const anchor = anchorOf(text, place.from, place.to);
          if (JSON.stringify(anchor) !== JSON.stringify(record.anchor))
            write({ ...record, anchor });
        }
      }
    },
    /** A file or a folder got another path in the application. */
    moved(newPath: (path: string) => string): void {
      for (const record of all()) {
        const path = newPath(record.path);
        if (path !== record.path) write({ ...record, path });
      }
    },
  };
}
