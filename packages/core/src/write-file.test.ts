import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { jsonText, writeWhole, writeWholeAsync } from "./write-file.js";

for (const [name, write] of [
  ["writeWhole", async (...args: Parameters<typeof writeWhole>) => writeWhole(...args)],
  ["writeWholeAsync", writeWholeAsync],
] as const) {
  const inFolder = async (run: (dir: string) => Promise<void>) => {
    const dir = mkdtempSync(join(tmpdir(), "kq-write-"));
    try {
      await run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test(`${name} makes the folders, replaces the text and leaves only the file`, () =>
    inFolder(async (dir) => {
      const file = join(dir, "a", "b", "record.json");
      await write(file, jsonText({ n: 1 }));
      await write(file, jsonText({ n: 2 }));
      assert.equal(readFileSync(file, "utf8"), '{\n  "n": 2\n}\n');
      assert.deepEqual(readdirSync(join(dir, "a", "b")), ["record.json"]);
    }));

  test(`${name} that fails says so, changes nothing and leaves nothing behind`, () =>
    inFolder(async (dir) => {
      // A folder has the name: the last step cannot be done.
      mkdirSync(join(dir, "taken", "inside"), { recursive: true });
      await assert.rejects(write(join(dir, "taken"), "text"));
      assert.deepEqual(readdirSync(dir), ["taken"]);
    }));

  test(
    `${name} keeps the permissions a file has, and gives a new one those asked for`,
    {
      skip: process.platform === "win32",
    },
    () =>
      inFolder(async (dir) => {
        const file = join(dir, "private.json");
        const mode = () => statSync(file).mode & 0o777;
        await write(file, "1", { mode: 0o600 });
        assert.equal(mode(), 0o600);
        await write(file, "2");
        assert.equal(mode(), 0o600);
      }),
  );
}
