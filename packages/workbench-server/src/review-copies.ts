/**
 * Sharing a manuscript as a file (ADR-0086 decisions 8 to 10). A copy goes out with the texts, the bibliography, the figures, the
 * PDF and, if the person leaves them in, the open comments. Whoever gets it has a project of its own made of it, in which the
 * text is locked and what they write is given back as another file. What comes back is added here by its id.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, posix } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { workspacePath } from "@kinquiria/harness";
import { domainAsync, refusal } from "./errors.js";
import type { History } from "./history.js";
import type { ManuscriptFiles } from "./history-service.js";
import { commentFiles, type createManuscriptComments } from "./manuscript-comments.js";
import type { Methods } from "./methods.js";
import { slug } from "./notebook-notes.js";
import { commentsOfPdf } from "./pdf-comments.js";
import { guestActor, type Signer } from "./person.js";
import {
  canTravel,
  MAX_REVIEW_BYTES,
  packCopy,
  packReview,
  type ReviewCopy,
  readReviewFile,
} from "./review-file.js";
import type { SuggestionsService } from "./suggestions.js";

type Params<M extends keyof Methods> = Methods[M]["params"];
type Result<M extends keyof Methods> = Methods[M]["result"];

/** What the project keeps of a copy it sent: enough to know its review when it comes back. */
interface SentCopy {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly at: string;
  readonly main: string;
}
/** What a project made of a copy says of it. */
export interface ReceivedCopy {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly from: string;
  readonly at: string;
  readonly ask?: string;
  readonly main: string;
  readonly files: readonly string[];
}

/** The copy the project at `projectDir` was made of; nothing in any other project. */
export function receivedCopy(projectDir: string): ReceivedCopy | undefined {
  const file = layoutPath(projectDir, "reviewCopy");
  if (!existsSync(file)) return undefined;
  // Damaged, it is still a copy to review: to go on as if it were not would unlock the text.
  return JSON.parse(readFileSync(file, "utf8")) as ReceivedCopy;
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const stemOf = (path: string) => basename(path).replace(/\.[^.]*$/, "");

/** Reads a review file from the disk of the person. */
async function open(file: string) {
  const { size } = await stat(file);
  if (size > MAX_REVIEW_BYTES) throw refusal("rejected", "the file is too large");
  return readReviewFile(await readFile(file));
}

/**
 * Makes the folder of a project out of a copy to review, beside the file it came in: its path, and whether it was made now. The
 * same file opened again is the folder that is there, with what was written in it.
 */
export async function unpackReviewCopy(file: string): Promise<{ path: string; made: boolean }> {
  const read = await open(file);
  if (read.kind === "review")
    throw refusal(
      "rejected",
      "This is a review that came back. Open it from the manuscript it is about, in Submit and share.",
    );
  const { copy } = read;
  const parent = dirname(file);
  const name = stemOf(file).replace(/^\.+/, "").trim() || "review";
  for (let n = 1; n <= 999; n++) {
    const path = join(parent, n === 1 ? name : `${name} ${n}`);
    if (await stat(path).catch(() => undefined)) {
      let there: ReceivedCopy | undefined;
      try {
        there = receivedCopy(path);
      } catch {
        // Something else is in the way.
      }
      if (there?.id === copy.id) return { path, made: false };
      continue;
    }
    await writeCopy(path, copy);
    return { path, made: true };
  }
  throw refusal("rejected", "there are too many folders with this name");
}

/** Whole or not at all: it is written beside its place and gets its name at the end. */
async function writeCopy(path: string, copy: ReviewCopy): Promise<void> {
  const draft = join(dirname(path), `.${basename(path)}.${randomUUID().slice(0, 8)}`);
  try {
    await mkdir(draft);
    const put = async (target: string, bytes: Buffer | string) => {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes, { flag: "wx" });
    };
    for (const one of copy.files) await put(join(draft, ...one.path.split("/")), one.bytes);
    for (const { name, text } of commentFiles(copy.comments))
      await put(layoutPath(draft, "comments", name), text);
    const { files, comments: _comments, ...about } = copy;
    const received: ReceivedCopy = {
      schemaVersion: 1,
      ...about,
      files: files.map((one) => one.path),
    };
    await put(layoutPath(draft, "reviewCopy"), json(received));
    await rename(draft, path);
  } catch (error) {
    await rm(draft, { recursive: true, force: true });
    throw error;
  }
}

export function createReviewCopies(options: {
  readonly projectDir: string;
  readonly signer: Signer;
  readonly now: () => Date;
  readonly history: Pick<History, "name">;
  readonly filesOf: (path: string) => Promise<ManuscriptFiles>;
  /** The main file of the manuscript `path` belongs to. */
  readonly rootOf: (path: string) => Promise<string>;
  readonly comments: Pick<
    ReturnType<typeof createManuscriptComments>,
    "open" | "own" | "join" | "known"
  >;
  readonly suggestions: Pick<SuggestionsService, "rows" | "receive">;
}) {
  const { projectDir, signer } = options;
  const at = (path: string) => workspacePath(projectDir, path);
  const isThere = async (path: string) =>
    (await stat(at(path)).catch(() => undefined))?.isFile() === true;
  const received = () => receivedCopy(projectDir);
  const signature = (): string => {
    const name = signer.signed();
    if (name === undefined)
      throw refusal("rejected", "say first how you sign: others see that name");
    return name;
  };

  /** What a copy of this manuscript has now, by kind. */
  async function parts(path: string) {
    const [main, files] = await Promise.all([options.rootOf(path), options.filesOf(path)]);
    const beside = main.replace(/\.tex$/i, ".pdf");
    return { main, ...files, pdf: (await isThere(beside)) ? beside : undefined };
  }
  /** The copies that were made and not saved yet: only one, the last. */
  let ready: { readonly sent: SentCopy; readonly files: ReviewCopy["files"] } | undefined;

  const mine = (paths: readonly string[]) => {
    const { comments, answers } = options.comments.own(paths);
    const suggestions = options.suggestions
      .rows((path) => paths.includes(path))
      .filter(({ by, status }) => by.byYou === true && status === "pending");
    return { comments, answers, suggestions };
  };

  /** The notes somebody wrote on the PDF of the open manuscript, each on its passage of the text. */
  async function takePdf(bytes: Buffer, path: string): Promise<Result<"review.take">> {
    const [main, files] = await Promise.all([options.rootOf(path), options.filesOf(path)]);
    const texts = await Promise.all(
      [...new Set([main, ...files.texts])].map(async (one) => ({
        path: one,
        text: await readFile(at(one), "utf8"),
      })),
    );
    const found = await commentsOfPdf(bytes, texts, options.now().toISOString());
    if (found.length === 0) throw refusal("rejected", "this PDF has no notes");
    const known = options.comments.known();
    const fresh = found.filter(({ id }) => !known.has(id));
    const comments = options.comments.join(found, [], (one) => one);
    const placed = fresh.filter(({ anchor }) => anchor.exact !== "").length;
    return {
      from: [...new Set(found.map(({ name }) => name))].join(", "),
      main,
      comments,
      suggestions: 0,
      notes: { placed, unplaced: fresh.length - placed },
    };
  }

  return {
    /** The main file of the copy this project was made of. */
    main: (): string | undefined => received()?.main,
    /** Whether this file came in a copy to review: its text stays as it came. A folder that has one stays too. */
    locked(path: string): boolean {
      const copy = received();
      return copy?.files.some((one) => one === path || one.startsWith(`${path}/`)) ?? false;
    },
    prepare: ({ path }: Params<"review.prepare">): Promise<Result<"review.prepare">> =>
      domainAsync(async () => {
        const { main, texts, bibliographies, figures, pdf } = await parts(path);
        const changed = async (one: string) =>
          (await stat(at(one)).catch(() => undefined))?.mtimeMs ?? 0;
        const made = pdf === undefined ? Number.POSITIVE_INFINITY : await changed(pdf);
        const written = await Promise.all([main, ...texts, ...bibliographies].map(changed));
        return {
          texts: texts.length,
          bibliographies: bibliographies.length,
          figures: figures.length,
          pdf: pdf !== undefined,
          ...(written.some((when) => when > made) && { pdfOld: true as const }),
          comments: options.comments.open(texts).length,
          suggestions: options.suggestions
            .rows((one) => texts.includes(one))
            .filter(({ status }) => status === "pending").length,
        };
      }),
    make: ({
      path,
      ask,
      comments,
      pdf: only,
    }: Params<"review.make">): Promise<Result<"review.make">> =>
      domainAsync(async () => {
        const from = signature();
        const { main, texts, bibliographies, figures, pdf } = await parts(path);
        const own = [...new Set([main, ...texts, ...bibliographies, ...figures])];
        if (only) {
          if (pdf === undefined) throw refusal("rejected", "this manuscript has no PDF yet");
          const id = `K-${randomUUID()}`;
          ready = {
            sent: { schemaVersion: 1, id, at: options.now().toISOString(), main },
            files: await Promise.all(
              own.map(async (one) => ({ path: one, bytes: await readFile(at(one)) })),
            ),
          };
          const file = await readFile(at(pdf));
          return { id, name: `${stemOf(main)}-review.pdf`, file: file.toString("base64") };
        }
        const all = pdf === undefined || own.includes(pdf) ? own : [...own, pdf];
        const odd = all.find((one) => !canTravel(one));
        if (odd !== undefined)
          throw refusal(
            "rejected",
            "“{odd}” cannot go in the file: other computers do not take its name or its kind",
            { odd },
          );
        const files = await Promise.all(
          all.map(async (one) => ({ path: one, bytes: await readFile(at(one)) })),
        );
        const id = `K-${randomUUID()}`;
        const now = options.now().toISOString();
        const words = ask?.trim();
        const file = packCopy({
          id,
          from,
          at: now,
          ...(words ? { ask: words } : {}),
          main,
          files,
          comments: comments ? options.comments.open(texts) : [],
        });
        ready = {
          sent: { schemaVersion: 1, id, at: now, main },
          files: files.filter((one) => own.includes(one.path)),
        };
        return { id, name: `${stemOf(main)}-review.kqreview`, file: file.toString("base64") };
      }),
    /** The file was saved: the version that went out is kept, and its review is known when it comes. */
    sent: ({ id }: Params<"review.sent">): Promise<Result<"review.sent">> =>
      domainAsync(async () => {
        if (ready?.sent.id !== id)
          throw refusal("not_found", "this copy is not the last one that was made");
        const { sent, files } = ready;
        const record = layoutPath(projectDir, "sentCopies", `${id}.json`);
        await mkdir(dirname(record), { recursive: true });
        await writeFile(record, json(sent), { flag: "wx" });
        ready = undefined;
        await options.history.name(files, { own: "sent" });
        return {};
      }),
    async received(): Promise<Result<"review.received">> {
      return domainAsync(async () => {
        const copy = received();
        if (copy === undefined) return {};
        const { from, at: when, ask, main, files } = copy;
        const { comments, answers, suggestions } = mine(files);
        return {
          copy: {
            from,
            at: when,
            ...(ask === undefined ? {} : { ask }),
            main,
            suggestions: suggestions.length,
            comments: comments.length + answers.length,
          },
        };
      });
    },
    give: (): Promise<Result<"review.give">> =>
      domainAsync(async () => {
        const copy = received();
        if (copy === undefined) throw refusal("rejected", "this is not a copy to review");
        const from = signature();
        const { comments, answers, suggestions } = mine(copy.files);
        const file = packReview({
          id: copy.id,
          from,
          at: options.now().toISOString(),
          comments,
          answers,
          suggestions: suggestions.flatMap(({ id, ts, path, change, anchor }) =>
            change.type !== "replace" || anchor === undefined
              ? []
              : [
                  {
                    id,
                    at: ts,
                    path,
                    change: {
                      quote: change.quote,
                      prefix: change.prefix,
                      suffix: change.suffix,
                      replacement: change.replacement,
                    },
                    anchor,
                  },
                ],
          ),
        });
        return {
          name: `${stemOf(copy.main)}-review-${slug(from, "reviewer")}.kqreview`,
          file: file.toString("base64"),
        };
      }),
    take: ({ file, path: open }: Params<"review.take">): Promise<Result<"review.take">> =>
      domainAsync(async () => {
        const bytes = Buffer.from(file, "base64");
        if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return takePdf(bytes, open);
        const read = readReviewFile(bytes);
        if (read.kind === "copy")
          throw refusal(
            "rejected",
            "this is a copy to review, not a review that came back: open it from the first page of the application",
          );
        const { review } = read;
        let sent: SentCopy;
        try {
          sent = JSON.parse(
            await readFile(layoutPath(projectDir, "sentCopies", `${review.id}.json`), "utf8"),
          ) as SentCopy;
        } catch {
          throw refusal(
            "rejected",
            "this review is of a manuscript that was not sent from this project",
          );
        }
        // A file that has another place now is known by its name; failing that, by the manuscript it is in.
        const here = async (path: string) => /\.tex$/i.test(path) && (await isThere(path));
        const main = (await here(sent.main))
          ? sent.main
          : await foundIn(projectDir, basename(sent.main));
        if (main === undefined)
          throw refusal("rejected", "“{main}” is not in the project any more", { main: sent.main });
        const texts = (await options.filesOf(main)).texts;
        const places = new Map<string, string>();
        for (const { path } of [...review.comments, ...review.suggestions])
          if (!places.has(path))
            places.set(
              path,
              (await here(path))
                ? path
                : (texts.find((one) => posix.basename(one) === posix.basename(path)) ?? main),
            );
        const pathOf = (path: string) => places.get(path) ?? main;
        const comments = options.comments.join(review.comments, review.answers, pathOf);
        const suggestions = await options.suggestions.receive(
          review.suggestions.map((one) => ({ ...one, path: pathOf(one.path) })),
          guestActor(review.from),
        );
        return { from: review.from, main, comments, suggestions };
      }),
  };
}
export type ReviewCopies = ReturnType<typeof createReviewCopies>;

/** The one manuscript of the project with this name, when it was moved outside the application. */
async function foundIn(projectDir: string, name: string): Promise<string | undefined> {
  const all = await readdir(projectDir, { recursive: true });
  const found = all
    .map((one) => one.split(/[\\/]/).join("/"))
    .filter(
      (one) => posix.basename(one) === name && !one.split("/").some((p) => p.startsWith(".")),
    );
  return found.length === 1 ? found[0] : undefined;
}
