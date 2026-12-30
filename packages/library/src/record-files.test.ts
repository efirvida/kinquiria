import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type RecordFolder, readFolder, stampFolders, unmoved } from "./record-files.js";

const DIRECTORIES = ["library/sources", "library/authors"];

function withLibrary(
  run: (tools: {
    write(path: string, value: unknown): void;
    remove(path: string): void;
    /** Gives a folder this time. */
    stand(path: string, at: Date): void;
    read(
      before?: ReadonlyMap<string, RecordFolder>,
      paths?: readonly string[],
    ): ReadonlyMap<string, RecordFolder>;
    moved(before: ReadonlyMap<string, RecordFolder>, paths?: readonly string[]): boolean;
  }) => void,
) {
  const root = mkdtempSync(join(tmpdir(), "record-files-"));
  const stamps = (before?: ReadonlyMap<string, RecordFolder>, paths?: readonly string[]) =>
    stampFolders(root, DIRECTORIES, before, paths && new Set(paths));
  try {
    for (const directory of DIRECTORIES) mkdirSync(join(root, directory), { recursive: true });
    run({
      write: (path, value) => writeFileSync(join(root, path), JSON.stringify(value)),
      remove: (path) => rmSync(join(root, path)),
      stand: (path, at) => utimesSync(join(root, path), at, at),
      read: (before, paths) =>
        new Map(
          [...stamps(before, paths)].map(([directory, now]) => [
            directory,
            readFolder(root, directory, () => [], now, before?.get(directory)),
          ]),
        ),
      moved: (before, paths) => !unmoved(before, stamps(before, paths)),
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("with the paths that changed only those files are read, and the result is that of a whole reading", () =>
  withLibrary(({ write, remove, read }) => {
    for (const id of ["S-0001", "S-0003", "S-0004"]) write(`library/sources/${id}.json`, { id });
    write("library/authors/P-0001.json", { id: "P-0001" });
    const before = read();
    write("library/sources/S-0002.json", { id: "S-0002" });
    write("library/sources/S-0003.json", { id: "S-0003", title: "Wake" });
    remove("library/sources/S-0004.json");
    const after = read(before, [
      "library/sources/S-0002.json",
      "library/sources/S-0003.json",
      "library/sources/S-0004.json",
    ]);
    const sources = after.get("library/sources")?.records;
    assert.deepEqual(sources, [
      { id: "S-0001" },
      { id: "S-0002" },
      { id: "S-0003", title: "Wake" },
    ]);
    assert.deepEqual(sources, read().get("library/sources")?.records);
    assert.equal(sources[0], before.get("library/sources")?.records[0], "the same record, kept");
    assert.equal(after.get("library/authors")?.records, before.get("library/authors")?.records);
  }));

test("a file that came in the same step of the clock as the last look is seen", () =>
  withLibrary(({ write, moved, read, stand }) => {
    write("library/sources/S-0001.json", { id: "S-0001" });
    const now = new Date();
    stand("library/sources", now);
    const before = read();
    write("library/sources/S-0002.json", { id: "S-0002" });
    stand("library/sources", now);
    assert.equal(moved(before, []), true);
  }));

test("a file that came or left with no word of it is seen", () =>
  withLibrary(({ write, remove, moved, read }) => {
    const before = read();
    write("library/sources/S-0001.json", { id: "S-0001" });
    assert.equal(moved(before, ["library/authors/P-0009.json"]), true);
    const after = read(before, []);
    assert.deepEqual(after.get("library/sources")?.records, [{ id: "S-0001" }]);
    remove("library/sources/S-0001.json");
    assert.deepEqual(read(after, []).get("library/sources")?.records, []);
  }));

test("when a folder is told, and not its files, all of it is looked at", () =>
  withLibrary(({ write, moved, read }) => {
    write("library/sources/S-0001.json", { id: "S-0001" });
    const before = read();
    write("library/sources/S-0001.json", { id: "S-0001", title: "Wake" });
    assert.equal(moved(before, ["library/authors/P-0009.json", "ledger/events.jsonl"]), false);
    for (const path of ["library/sources", "library", ""])
      assert.equal(moved(before, [path]), true, JSON.stringify(path));
    assert.equal(moved(before), true);
  }));
