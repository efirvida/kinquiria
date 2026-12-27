import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readingListTools } from "@kinquiria/harness";
import { createReading } from "./reading.js";
import { errorOf, withHarness } from "./test-support.js";

test("a reference is marked to read or read, with what the person takes from it, and the table finds it", () =>
  withHarness(async ({ call, raw }) => {
    const qualifiedRef = "thesis:S-0001";
    assert.deepEqual(await call("reading.list", {}), { marks: [] });
    await call("reading.set", { qualifiedRef, state: "to_read" });
    await call("reading.set", { qualifiedRef: "thesis:S-0002", state: "read" });
    const toRead = await call("library.sources", { reading: "to_read" });
    assert.deepEqual(
      toRead.rows.map((row) => row.qualifiedRef),
      [qualifiedRef],
    );
    // What is not given stays.
    await call("reading.set", { qualifiedRef, takeaway: "  Good only\n on coarse grids " });
    await call("reading.set", { qualifiedRef, state: "read" });
    const mark = (await call("reading.list", {})).marks.find(
      (m) => m.qualifiedRef === qualifiedRef,
    );
    assert.equal(mark?.state, "read");
    assert.equal(mark?.takeaway, "Good only on coarse grids");
    assert.equal((await call("library.sources", { reading: "read" })).total, 2);
    assert.equal((await call("library.sources", { reading: "to_read" })).total, 0);
    await call("reading.set", { qualifiedRef, state: "none", takeaway: "" });
    assert.deepEqual(
      (await call("reading.list", {})).marks.map((m) => m.qualifiedRef),
      ["thesis:S-0002"],
    );
    assert.equal(
      errorOf(await raw("reading.set", { qualifiedRef, takeaway: "x".repeat(401) })).code,
      "invalid_params",
    );
  }));

test("two references that were joined have one mark, the newest, and a damaged file is not written over", async () => {
  const projectDir = mkdtempSync(join(tmpdir(), "reading-"));
  let day = 1;
  let joined = false;
  const reading = createReading({
    projectDir,
    now: () => new Date(Date.UTC(2026, 0, day++)),
    current: (ref) => (joined && ref === "a:S-2" ? "a:S-1" : ref),
    changed: () => {},
  });
  reading.set({ qualifiedRef: "a:S-1", state: "to_read", takeaway: "The older says this" });
  reading.set({ qualifiedRef: "a:S-2", state: "read" });
  joined = true;
  assert.deepEqual(
    reading.marks().map(({ at: _, ...mark }) => mark),
    [{ qualifiedRef: "a:S-1", state: "read", takeaway: "The older says this" }],
  );
  const list = readingListTools(async () =>
    reading.marks().map(({ qualifiedRef, takeaway = "" }) => ({
      ref: qualifiedRef,
      title: "A work",
      takeaway,
    })),
  );
  assert.match(JSON.stringify(await list[0]?.execute({})), /The older says this/);
  const file = join(projectDir, ".kinquiria/reading.json");
  const damaged = readFileSync(file, "utf8").slice(0, 30);
  writeFileSync(file, damaged);
  assert.throws(() => reading.marks(), /cannot be read/);
  assert.throws(() => reading.set({ qualifiedRef: "a:S-1", state: "read" }), /cannot be read/);
  assert.equal(readFileSync(file, "utf8"), damaged);
});
