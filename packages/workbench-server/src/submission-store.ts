/**
 * What the check before submitting keeps (ADR-0023), in the application's folder: the rules and the lists, one file each
 * and never written twice, so that a check says which version it used; the checks; and for each manuscript what the person
 * chose, answered and set aside.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import type { TextAnchor } from "@kinquiria/formats";
import type { Methods } from "./methods.js";

export type SubmissionView = Methods["submission.get"]["result"];
export type Rules = SubmissionView["rules"][number];
export type List = SubmissionView["lists"][number];
type Check = NonNullable<SubmissionView["check"]>;
export type Finding = Check["sections"][number]["findings"][number];

export interface Said {
  readonly by: string;
  /** How they signed then; not there while they had given no name. */
  readonly name?: string;
  readonly at: string;
}
/** A check as it was made: what changed since and what was set aside are said when it is read. */
export interface CheckRecord {
  readonly schemaVersion: 1;
  readonly kind: "submission-check";
  readonly id: string;
  readonly path: string;
  readonly at: string;
  readonly by: string;
  /** The files it read, with the revision of each. */
  readonly files: Readonly<Record<string, string>>;
  readonly rules?: string;
  readonly list?: string;
  readonly review?: string;
  readonly sections: readonly {
    readonly id: Check["sections"][number]["id"];
    readonly findings: readonly Finding[];
  }[];
}
/** The answer to an item of a checklist. */
export interface ItemAnswer extends Said {
  /** `suggested`: a model found the passage and the person has not said anything yet. */
  readonly state: "present" | "partial" | "missing" | "na" | "suggested";
  readonly path?: string;
  readonly anchor?: TextAnchor;
  readonly reason?: string;
  /** The passage was found by a model, whoever confirmed it. */
  readonly found?: "model";
}
export interface ManuscriptRecord {
  readonly schemaVersion: 1;
  readonly kind: "submission-manuscript";
  readonly path: string;
  readonly rules?: string;
  readonly list?: string;
  /** By the id of the finding. */
  readonly aside: Readonly<Record<string, Said & { readonly reason: string }>>;
  /** By the id of the list, then by the number of the item. */
  readonly items: Readonly<Record<string, Readonly<Record<string, ItemAnswer>>>>;
  readonly statement?: { readonly text?: string; readonly confirmed?: Said };
}

/** As many checks as are kept of a manuscript for a person to go back to. */
const MOST_CHECKS = 20;

export function createSubmissionStore(projectDir: string) {
  const folder = (name: string) => join(layoutPath(projectDir, "submission"), name);

  function write(name: string, id: string, value: unknown): void {
    mkdirSync(folder(name), { recursive: true });
    const temporary = join(folder(name), `.${id}.${randomUUID()}.tmp`);
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
    renameSync(temporary, join(folder(name), `${id}.json`));
  }
  /** A file that is not what it should be is left alone and not shown. */
  function read<T>(name: string, file: string, isIt: (value: T) => boolean): T | undefined {
    try {
      const value = JSON.parse(readFileSync(join(folder(name), file), "utf8")) as T;
      return isIt(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }
  const all = <T>(name: string, isIt: (value: T) => boolean): T[] =>
    existsSync(folder(name))
      ? readdirSync(folder(name))
          .filter((file) => file.endsWith(".json"))
          .flatMap((file) => read(name, file, isIt) ?? [])
      : [];

  const manuscriptId = (path: string) =>
    `M-${createHash("sha256").update(path).digest("hex").slice(0, 16)}`;
  const isManuscript = (value: ManuscriptRecord) =>
    value.kind === "submission-manuscript" &&
    value.schemaVersion === 1 &&
    typeof value.path === "string" &&
    typeof value.aside === "object" &&
    typeof value.items === "object";
  const isCheck = (value: CheckRecord) =>
    value.kind === "submission-check" && value.schemaVersion === 1 && Array.isArray(value.sections);
  const byAge = (a: { addedAt: string; name: string }, b: { addedAt: string; name: string }) =>
    b.addedAt.localeCompare(a.addedAt) || a.name.localeCompare(b.name);

  /** Rules and lists are added and never changed; the fields that say what a file is are not shown. */
  const versioned = <
    T extends { readonly id: string; readonly addedAt: string; readonly name: string },
  >(
    name: string,
    letter: string,
    items: (value: T) => unknown,
  ) => ({
    all: (): T[] =>
      all<T>(
        name,
        (value) =>
          [value.id, value.addedAt, value.name].every((one) => typeof one === "string") &&
          Array.isArray(items(value)),
      ).sort(byAge),
    add(value: Omit<T, "id" | "addedAt">, at: string): string {
      const id = `${letter}-${randomUUID()}`;
      write(name, id, { ...value, id, addedAt: at });
      return id;
    },
  });

  const checksOf = (path: string): CheckRecord[] =>
    all<CheckRecord>("checks", isCheck)
      .filter((one) => one.path === path)
      .sort((a, b) => b.id.localeCompare(a.id));

  return {
    rules: versioned<Rules>("rules", "J", (value) => value.sections),
    lists: versioned<List>("lists", "L", (value) => value.items),
    checks: (path: string) => checksOf(path).slice(0, MOST_CHECKS),
    /** Numbered as they are made: the last has the highest. */
    nextCheckId: (): string => {
      const last = existsSync(folder("checks"))
        ? Math.max(
            0,
            ...readdirSync(folder("checks")).map((file) => Number.parseInt(file.slice(2), 10) || 0),
          )
        : 0;
      return `K-${String(last + 1).padStart(6, "0")}`;
    },
    writeCheck: (check: CheckRecord) => write("checks", check.id, check),
    manuscript: (path: string): ManuscriptRecord =>
      read<ManuscriptRecord>("manuscripts", `${manuscriptId(path)}.json`, isManuscript) ?? {
        schemaVersion: 1,
        kind: "submission-manuscript",
        path,
        aside: {},
        items: {},
      },
    writeManuscript: (record: ManuscriptRecord) =>
      write("manuscripts", manuscriptId(record.path), record),
    /** A file or a folder got another path in the application. */
    moved(newPath: (path: string) => string): void {
      for (const record of all<ManuscriptRecord>("manuscripts", isManuscript)) {
        const path = newPath(record.path);
        const items = Object.fromEntries(
          Object.entries(record.items).map(([list, answers]) => [
            list,
            Object.fromEntries(
              Object.entries(answers).map(([n, answer]) => [
                n,
                answer.path === undefined ? answer : { ...answer, path: newPath(answer.path) },
              ]),
            ),
          ]),
        );
        const next = { ...record, path, items };
        if (JSON.stringify(next) !== JSON.stringify(record))
          write("manuscripts", manuscriptId(path), next);
      }
      for (const check of all<CheckRecord>("checks", isCheck)) {
        const next: CheckRecord = {
          ...check,
          path: newPath(check.path),
          files: Object.fromEntries(
            Object.entries(check.files).map(([path, revision]) => [newPath(path), revision]),
          ),
          sections: check.sections.map((section) => ({
            ...section,
            findings: section.findings.map((one) => ({
              ...one,
              passages: one.passages.map((passage) =>
                passage.path === undefined ? passage : { ...passage, path: newPath(passage.path) },
              ),
            })),
          })),
        };
        if (JSON.stringify(next) !== JSON.stringify(check)) write("checks", check.id, next);
      }
    },
  };
}
