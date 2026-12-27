import assert from "node:assert/strict";
import { test } from "node:test";
import { type Read, withChange } from "../src/renderer/views/analysis/deposit-model.ts";

test("what the person says of a part, of a file or of the package is there at once, and nothing else changes", () => {
  const read = {
    title: "T",
    way: "open",
    parts: [
      { id: "data", goes: true, files: [{ path: "a.csv", bytes: 1, goes: true, says: [] }] },
      { id: "code", goes: true, files: [{ path: "a.py", bytes: 1, goes: true, says: [] }] },
    ],
  } as unknown as Read;
  assert.equal(withChange(read, { part: { id: "data", goes: false } }).parts[0]?.goes, false);
  assert.equal(withChange(read, { part: { id: "data", goes: false } }).parts[1]?.goes, true);
  const one = withChange(read, { file: { path: "a.py", goes: false } });
  assert.deepEqual(
    one.parts.map(({ files }) => files[0]?.goes),
    [true, false],
  );
  assert.equal(withChange(read, { way: "closed" }).way, "closed");
  assert.equal(withChange(read, { way: "closed" }).title, "T");
});
