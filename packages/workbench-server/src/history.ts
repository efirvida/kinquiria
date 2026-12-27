/**
 * The versions of the project's texts (ADR-0086), kept by the application in its own folder with nothing to set up: each
 * content once, compressed and named by its hash, and one file for the versions of each path. A version with a name covers
 * a whole manuscript. A history that cannot be written never stops a save: the list says what happened.
 */

import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { layoutPath } from "@kinquiria/core";
import { writeWholeAsync } from "@kinquiria/core/write-file";
import { changesBetween, formatOf, isTextFormat } from "@kinquiria/formats";
import { refusal } from "./errors.js";

const pack = promisify(gzip);
const unpack = promisify(gunzip);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Saves of one person closer than this are one version: the text is saved each time the person stops typing. */
const ONE_SITTING = 10 * MINUTE;
/** …unless a save takes out this many words or more: what was there stays as its own version. */
const MANY_WORDS = 30;
/** A text larger than this has no versions. */
const MAX_BYTES = 8 * 1024 * 1024;

export type HistoryAuthor = "you" | "agent" | "outside";
/** What made the application give a name by itself. */
export type OwnName = "as-came" | "before-agent" | "before-restore" | "sent" | "submission";

export interface Version {
  readonly id: string;
  /** When its text was last saved, and when the sitting it belongs to began. */
  readonly at: string;
  readonly since: string;
  readonly by: readonly HistoryAuthor[];
  readonly content: string;
  readonly bytes: number;
  /** Words this version has and the one before did not, and the other way round. */
  readonly added: number;
  readonly removed: number;
}
/** A version with a name: every file of the manuscript, as it was. */
export interface NamedVersion {
  readonly id: string;
  readonly at: string;
  readonly name?: string;
  readonly own?: OwnName;
  readonly files: readonly {
    readonly path: string;
    readonly content: string;
    readonly bytes: number;
  }[];
}
interface PathRecord {
  readonly schemaVersion: 1;
  readonly path: string;
  readonly versions: readonly Version[];
}
interface NamedRecord {
  readonly schemaVersion: 1;
  readonly named: readonly NamedVersion[];
}

const hashOf = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const isMissing = (error: unknown) =>
  (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";

/** Whether the versions of this path are kept: a text a person writes, not data and not what a program made. */
export const hasVersions = (path: string): boolean => {
  const format = formatOf(path);
  return (
    format === "ipynb" || (isTextFormat(format) && !/\.(csv|tsv|json|jsonl|log|aux)$/i.test(path))
  );
};

/** Data in rows: its versions are not kept one by one, and the file as it was before the first change here is. */
const isTable = (path: string): boolean => /\.(csv|tsv)$/i.test(path);

const wordsIn = (text: string): number => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
export function wordsChanged(before: string, after: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const { from, to, text } of changesBetween(before, after)) {
    added += wordsIn(text);
    removed += wordsIn(before.slice(from, to));
  }
  return { added, removed };
}

/** The versions that stay: all of the last day, one for each hour of the last week, one for each day before. The newest of each. */
export function thinned(versions: readonly Version[], now: number): Version[] {
  const seen = new Set<string>();
  return [...versions]
    .reverse()
    .filter((version, index) => {
      const at = Date.parse(version.at);
      const age = now - at;
      if (index === 0 || age < DAY) return true;
      const slot = age < 7 * DAY ? `h${Math.floor(at / HOUR)}` : `d${Math.floor(at / DAY)}`;
      if (seen.has(slot)) return false;
      seen.add(slot);
      return true;
    })
    .reverse();
}

export function createHistory(options: {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly changed: (paths: readonly string[]) => void;
}) {
  const root = () => layoutPath(options.projectDir, "history");
  const contentFile = (hash: string) => join(root(), "contents", hash.slice(0, 2), `${hash}.gz`);
  const pathFile = (path: string) =>
    join(root(), "texts", `${hashOf(Buffer.from(path)).slice(0, 32)}.json`);
  const namedFile = () => join(root(), "named.json");
  let problem: string | undefined;

  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const run = tail.then(work, work);
    tail = run.catch(() => undefined);
    return run;
  };

  const put = (file: string, bytes: Buffer | string) => writeWholeAsync(file, bytes);
  async function begin(): Promise<void> {
    const ignore = join(root(), ".gitignore");
    // Git would keep all of it twice.
    if (!(await stat(ignore).catch(() => undefined)))
      await put(ignore, "# The versions Kinquiria keeps. Git has its own.\n*\n");
  }

  async function keepContent(bytes: Buffer): Promise<string> {
    const hash = hashOf(bytes);
    if (!(await stat(contentFile(hash)).catch(() => undefined)))
      await put(contentFile(hash), await pack(bytes));
    return hash;
  }
  async function contentOf(hash: string): Promise<Buffer> {
    const bytes = await unpack(await readFile(contentFile(hash))).catch(() => undefined);
    if (bytes === undefined || hashOf(bytes) !== hash)
      throw refusal("not_found", "The text of this version is missing or damaged.");
    return bytes;
  }

  const readJson = async (file: string): Promise<unknown> => {
    try {
      return JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  };
  async function versionsOf(path: string): Promise<readonly Version[]> {
    const record = (await readJson(pathFile(path))) as PathRecord | undefined;
    return record?.schemaVersion === 1 && Array.isArray(record.versions) ? record.versions : [];
  }
  const writeVersions = (path: string, versions: readonly Version[]) =>
    put(pathFile(path), JSON.stringify({ schemaVersion: 1, path, versions } satisfies PathRecord));
  async function allNamed(): Promise<readonly NamedVersion[]> {
    const record = (await readJson(namedFile())) as NamedRecord | undefined;
    return record?.schemaVersion === 1 && Array.isArray(record.named) ? record.named : [];
  }
  const writeNamed = (named: readonly NamedVersion[]) =>
    put(namedFile(), JSON.stringify({ schemaVersion: 1, named } satisfies NamedRecord));

  /** The versions of `path` with `bytes` as the newest one. */
  async function withNewest(
    versions: readonly Version[],
    bytes: Buffer,
    by: HistoryAuthor,
    apart: boolean,
  ): Promise<readonly Version[]> {
    const last = versions.at(-1);
    const content = await keepContent(bytes);
    if (last?.content === content) return versions;
    const now = options.now().toISOString();
    const text = bytes.toString("utf8");
    const before = last && (await contentOf(last.content).catch(() => undefined))?.toString("utf8");
    const step = wordsChanged(before ?? "", text);
    const joins =
      !apart &&
      last !== undefined &&
      by !== "outside" &&
      !last.by.includes("outside") &&
      Date.parse(now) - Date.parse(last.since) < ONE_SITTING &&
      step.removed < MANY_WORDS;
    if (!joins)
      return [
        ...versions,
        {
          id: `V-${randomUUID().slice(0, 8)}`,
          at: now,
          since: now,
          by: [by],
          content,
          bytes: bytes.length,
          ...step,
        },
      ];
    const previous = versions.at(-2);
    const from = previous && (await contentOf(previous.content).catch(() => undefined));
    return [
      ...versions.slice(0, -1),
      {
        ...last,
        at: now,
        by: [...new Set([...last.by, by])],
        content,
        bytes: bytes.length,
        ...wordsChanged(from?.toString("utf8") ?? "", text),
      },
    ];
  }

  /** Runs what keeps the history; a failure is remembered for the list, and the save it came from goes on. */
  const quietly = (paths: readonly string[], work: () => Promise<void>): Promise<void> =>
    serial(async () => {
      try {
        await begin();
        await work();
        problem = undefined;
      } catch (error) {
        problem = (error as NodeJS.ErrnoException).code ?? "unreadable";
      }
      options.changed(paths);
    });

  /** The table as it was before anything was changed here, once: the later changes do not replace it. */
  async function keepAsCame(path: string, bytes: Buffer): Promise<void> {
    const all = await allNamed();
    if (all.some(({ own, files }) => own === "as-came" && files.some((f) => f.path === path)))
      return;
    const content = await keepContent(bytes);
    await writeNamed([
      ...all,
      {
        id: `N-${randomUUID().slice(0, 8)}`,
        at: options.now().toISOString(),
        own: "as-came",
        files: [{ path, content, bytes: bytes.length }],
      },
    ]);
  }

  /** The files that nothing names any more go. */
  async function sweep(): Promise<void> {
    const used = new Set((await allNamed()).flatMap(({ files }) => files.map((f) => f.content)));
    for (const { versions } of await everyText()) for (const v of versions) used.add(v.content);
    const contents = join(root(), "contents");
    for (const folder of await readdir(contents).catch(() => []))
      for (const name of await readdir(join(contents, folder)))
        if (name.endsWith(".gz") && !used.has(name.slice(0, -3)))
          await unlink(join(contents, folder, name));
  }
  async function everyText(): Promise<PathRecord[]> {
    const folder = join(root(), "texts");
    const names = (await readdir(folder).catch(() => [])).filter((name) => name.endsWith(".json"));
    const records = await Promise.all(
      names.map((name) => readJson(join(folder, name)).catch(() => undefined)),
    );
    // One that cannot be read may name contents: nothing is swept then.
    if (records.some((one) => (one as PathRecord | undefined)?.schemaVersion !== 1))
      throw refusal("rejected", "Part of the versions cannot be read.");
    return records as PathRecord[];
  }

  return {
    /**
     * A text was written: `before` is what was there. What was there and is not the last version was changed by another
     * program, and is kept as such.
     */
    wrote(path: string, before: Buffer | undefined, after: Buffer, by: HistoryAuthor = "you") {
      if (isTable(path))
        return before === undefined || before.length === 0
          ? Promise.resolve()
          : quietly([path], () => keepAsCame(path, before));
      if (!hasVersions(path) || after.length > MAX_BYTES) return Promise.resolve();
      return quietly([path], async () => {
        let versions = await versionsOf(path);
        const known = versions.length > 0;
        if (before !== undefined && before.length > 0 && before.length <= MAX_BYTES)
          if (versions.at(-1)?.content !== hashOf(before))
            versions = await withNewest(versions, before, known ? "outside" : "you", true);
        const opened = !known && versions.length > 0;
        versions = await withNewest(versions, after, by, opened);
        await writeVersions(path, thinned(versions, options.now().getTime()));
      });
    },
    /** Another program changed a file: only one that has versions gets one more. */
    outside(path: string, now: Buffer) {
      if (!hasVersions(path) || now.length > MAX_BYTES) return Promise.resolve();
      return quietly([path], async () => {
        const versions = await versionsOf(path);
        if (versions.length === 0) return;
        await writeVersions(path, await withNewest(versions, now, "outside", true));
      });
    },
    /** A file took another name: its versions go with it, those with a name included. */
    moved(from: string, to: string) {
      return quietly([from, to], async () => {
        for (const { path, versions } of await everyText()) {
          if (path !== from && !path.startsWith(`${from}/`)) continue;
          const now = to + path.slice(from.length);
          await writeVersions(
            now,
            [...versions, ...(await versionsOf(now))].sort((a, b) => (a.at < b.at ? -1 : 1)),
          );
          await unlink(pathFile(path));
        }
        const named = await allNamed();
        const follow = (path: string) =>
          path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
        await writeNamed(
          named.map((one) => ({
            ...one,
            files: one.files.map((file) => ({ ...file, path: follow(file.path) })),
          })),
        );
      });
    },
    async list(path: string) {
      await tail.catch(() => undefined);
      const named = (await allNamed()).flatMap((one) => {
        const file = one.files.find((f) => f.path === path);
        return file ? [{ ...one, content: file.content }] : [];
      });
      return { versions: await versionsOf(path), named, problem };
    },
    /** The bytes of `path` in a version of it, with a name or without. */
    async read(path: string, id: string): Promise<Buffer> {
      const hash =
        (await versionsOf(path)).find((one) => one.id === id)?.content ??
        (await allNamed()).find((one) => one.id === id)?.files.find((f) => f.path === path)
          ?.content;
      if (hash === undefined) throw refusal("not_found", "This version is not kept any more.");
      return contentOf(hash);
    },
    contentOf,
    async named(id: string): Promise<NamedVersion | undefined> {
      return (await allNamed()).find((one) => one.id === id);
    },
    /** Keeps these files as one version with a name: the person's, or one of the application's. */
    name(
      files: readonly { readonly path: string; readonly bytes: Buffer }[],
      as: { readonly name: string } | { readonly own: OwnName },
    ): Promise<NamedVersion> {
      return serial(async () => {
        await begin();
        const kept: NamedVersion = {
          id: `N-${randomUUID().slice(0, 8)}`,
          at: options.now().toISOString(),
          ...as,
          files: await Promise.all(
            files.map(async ({ path, bytes }) => ({
              path,
              content: await keepContent(bytes),
              bytes: bytes.length,
            })),
          ),
        };
        const all = await allNamed();
        // One of the application's says a moment, and the same text again is the same one.
        const last = "own" in as ? all.findLast(({ own }) => own === as.own) : undefined;
        const holds = (one: NamedVersion) =>
          JSON.stringify(one.files.map(({ path, content }) => [path, content]).sort());
        if (last !== undefined && holds(last) === holds(kept)) return last;
        await writeNamed([...all, kept]);
        options.changed(files.map(({ path }) => path));
        return kept;
      });
    },
    /** Another name for one that has it, a name for one of the application's, or none: then it is one more to thin out. */
    rename(id: string, name: string | null): Promise<void> {
      return serial(async () => {
        const all = await allNamed();
        const one = all.find((version) => version.id === id);
        if (one === undefined) throw refusal("not_found", "This version is not kept any more.");
        const { own: _own, ...rest } = one;
        await writeNamed(
          all.flatMap((version) =>
            version !== one ? [version] : name === null ? [] : [{ ...rest, name }],
          ),
        );
        if (name === null) await sweep();
        options.changed(one.files.map(({ path }) => path));
      });
    },
    async space() {
      await tail.catch(() => undefined);
      const [texts, named] = [await everyText(), await allNamed()];
      const sizes = new Map<string, number>();
      const contents = join(root(), "contents");
      for (const folder of await readdir(contents).catch(() => []))
        for (const name of await readdir(join(contents, folder)))
          sizes.set(name.replace(/\.gz$/, ""), (await stat(join(contents, folder, name))).size);
      const limit = options.now().getTime() - 30 * DAY;
      const isOld = (versions: readonly Version[], one: Version) =>
        Date.parse(one.at) < limit && one !== versions.at(-1);
      const stays = new Set(named.flatMap(({ files }) => files.map((f) => f.content)));
      const goes = new Set<string>();
      let old = 0;
      for (const { versions } of texts)
        for (const one of versions)
          if (isOld(versions, one)) {
            old += 1;
            goes.add(one.content);
          } else stays.add(one.content);
      const sum = (hashes: Iterable<string>) =>
        [...hashes].reduce((total, hash) => total + (sizes.get(hash) ?? 0), 0);
      return {
        versions: texts.reduce((total, { versions }) => total + versions.length, named.length),
        files: new Set([
          ...texts.map(({ path }) => path),
          ...named.flatMap(({ files }) => files.map((f) => f.path)),
        ]).size,
        bytes: sum(sizes.keys()),
        named: named.length,
        old: { versions: old, bytes: sum([...goes].filter((hash) => !stays.has(hash))) },
      };
    },
    /** Those without a name older than thirty days go; the newest of each text stays. */
    clear(): Promise<void> {
      return serial(async () => {
        const limit = options.now().getTime() - 30 * DAY;
        const texts = await everyText();
        for (const { path, versions } of texts)
          await writeVersions(
            path,
            versions.filter((one, i) => i === versions.length - 1 || Date.parse(one.at) >= limit),
          );
        await sweep();
        options.changed(texts.map(({ path }) => path));
      });
    },
    settled: () =>
      tail.then(
        () => undefined,
        () => undefined,
      ),
  };
}
export type History = ReturnType<typeof createHistory>;
