import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { VIEWERS } from "../src/renderer/viewers/index.ts";
import type { DocumentHandle } from "../src/renderer/viewers/types.ts";

const text = VIEWERS.find((viewer) => viewer.id === "text");

/** The parts of a handle the contributions read. */
function handle(
  path: string,
  body: string | undefined,
  bytes: number,
  limit?: string,
): DocumentHandle {
  return {
    path,
    format: "text",
    text: body,
    read: {
      format: "text",
      path,
      bytes,
      ...(limit === undefined ? {} : { limit: { editable: false, reason: limit } }),
    },
  } as unknown as DocumentHandle;
}

describe("what the text viewer adds to the host's chrome", () => {
  it("says size, lines, encoding and line ending of a file it edits, and lets it be saved", () => {
    assert.ok(text);
    const got = text.contributions(handle("data/batch-notes.txt", "a\nb\n", 1200));
    assert.deepEqual(got.meta, ["1.2 kB", "2 lines", "UTF-8", "LF"]);
    assert.deepEqual(
      got.status.map((item) => item.text),
      ["UTF-8", "Plain Text", "LF"],
    );
    assert.deepEqual(got.save, { editable: true });
  });

  it("reads CRLF from the text", () => {
    assert.ok(text);
    const got = text.contributions(handle("a.md", "a\r\nb\r\n", 6));
    assert.equal(got.meta.at(-1), "CRLF");
    assert.deepEqual(
      got.status.map((item) => item.text),
      ["UTF-8", "Markdown", "CRLF"],
    );
  });

  it("marks a file above the edit limit read-only, with the reason, and cannot count what it did not read", () => {
    assert.ok(text);
    const got = text.contributions(handle("data/raw-log.txt", undefined, 3_400_000, "too large"));
    assert.deepEqual(got.meta, ["3.4 MB", "UTF-8"]);
    assert.equal(got.status[0]?.text, "Read-only");
    assert.equal(got.status[0]?.icon, "lock");
    assert.deepEqual(got.save, {
      editable: false,
      reason: "Not editable: the file is over the 2 MB edit limit",
    });
  });
});
