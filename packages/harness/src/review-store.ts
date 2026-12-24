/**
 * Where the reviews of a project are kept (ADR-0079): a folder for each, with `review.json` that a person can read, the
 * texts as they were frozen in each round, and the invalid answers of models as they came.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { layoutPath, REVIEW_SCHEMA, type Review } from "@kinquiria/core";

const ID = /^R-\d{4,}$/;
const FILE = /^round-\d+\/i\d+\.txt$/;

export interface ReviewStore {
  /** The reviews, the newest first, and the ids of the ones that cannot be read. */
  list(): { readonly reviews: readonly Review[]; readonly unreadable: readonly string[] };
  read(id: string): Review | undefined;
  /** Takes the next id. It is written before it is returned. */
  create(make: (id: string) => Review): Review;
  write(review: Review): void;
  /** Keeps a frozen text; answers the name to record. */
  keepText(id: string, round: number, item: string, text: string): string;
  text(id: string, file: string): string | undefined;
  /** The folder of the answers that did not follow the shape. */
  invalidDir(id: string): string;
  remove(id: string): void;
}

export function createReviewStore(projectDir: string): ReviewStore {
  const root = layoutPath(projectDir, "reviews");
  const folder = (id: string): string => {
    if (!ID.test(id)) throw new Error("not the id of a review");
    return join(root, id);
  };
  const ids = (): string[] =>
    existsSync(root)
      ? readdirSync(root)
          .filter((name) => ID.test(name) && lstatSync(join(root, name)).isDirectory())
          .sort((a, b) => Number(b.slice(2)) - Number(a.slice(2)))
      : [];
  const read = (id: string): Review | undefined => {
    const file = join(folder(id), "review.json");
    if (!existsSync(file)) return undefined;
    let value: Partial<Review> | null;
    try {
      value = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      value = null;
    }
    if (value?.schema !== REVIEW_SCHEMA || value.id !== id || !Array.isArray(value.rounds))
      throw new Error(`The review ${id} cannot be read.`);
    return value as Review;
  };
  // Beside the file, then a rename: whoever reads finds the old review or the new one, whole.
  const write = (review: Review): void => {
    const file = join(folder(review.id), "review.json");
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(review, null, 2)}\n`);
    renameSync(temporary, file);
  };
  return {
    list() {
      const reviews: Review[] = [];
      const unreadable: string[] = [];
      for (const id of ids())
        try {
          const review = read(id);
          if (review !== undefined) reviews.push(review);
        } catch {
          unreadable.push(id);
        }
      return { reviews, unreadable };
    },
    read,
    create(make) {
      mkdirSync(root, { recursive: true });
      const last = Number(ids()[0]?.slice(2) ?? 0);
      const id = `R-${String(last + 1).padStart(4, "0")}`;
      mkdirSync(folder(id));
      const review = make(id);
      write(review);
      return review;
    },
    write,
    keepText(id, round, item, text) {
      const name = `round-${round}/${item}.txt`;
      if (!FILE.test(name)) throw new Error("not the name of a frozen text");
      mkdirSync(join(folder(id), `round-${round}`), { recursive: true });
      writeFileSync(join(folder(id), name), text);
      return name;
    },
    text(id, file) {
      if (!FILE.test(file)) return undefined;
      const path = join(folder(id), file);
      return existsSync(path) ? readFileSync(path, "utf8") : undefined;
    },
    invalidDir(id) {
      const path = join(folder(id), "invalid");
      mkdirSync(path, { recursive: true });
      return path;
    },
    remove(id) {
      rmSync(folder(id), { recursive: true, force: true });
    },
  };
}
