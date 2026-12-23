import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { choicesFor, VIEWERS } from "../src/renderer/viewers/index.ts";
import { indentOf } from "../src/renderer/viewers/shared/text/indent.ts";
import type { DocumentHandle } from "../src/renderer/viewers/types.ts";

const text = VIEWERS.find((viewer) => viewer.id === "text");
const csv = VIEWERS.find((viewer) => viewer.id === "csv");

/** The parts of a handle a description reads. */
function handle(path: string, body: string | undefined, bytes: number, read = {}): DocumentHandle {
  return {
    path,
    format: "text",
    text: body,
    read: { format: "text", path, bytes, ...read },
  } as unknown as DocumentHandle;
}

describe("what is said of a text before its viewer has loaded", () => {
  it("the kind, the size in lines, the encoding and the line ending", () => {
    assert.ok(text);
    assert.deepEqual(text.describe(handle("data/batch-notes.txt", "a\nb\n", 1200)), {
      kind: "Plain text",
      size: "2 lines, 1.2 kB",
      text: "UTF-8, LF",
    });
  });

  it("reads CRLF from the text", () => {
    assert.ok(text);
    assert.equal(text.describe(handle("a.bib", "a\r\nb\r\n", 6)).text, "UTF-8, CRLF");
  });

  it("a text above the edit limit is read only, and what was not read is not counted", () => {
    assert.ok(text);
    const got = text.describe(
      handle("data/raw-log.txt", undefined, 3_400_000, {
        limit: { editable: false, reason: "too large" },
      }),
    );
    assert.deepEqual(got, { kind: "Read only · Plain text", size: "3.4 MB", text: "UTF-8" });
  });
});

describe("what is said of a table before its viewer has loaded", () => {
  it("rows by columns, and the separator the text has, not the one of the name", () => {
    assert.ok(csv);
    const facts = { columns: ["a", "b"], totalRows: 3, delimiter: "," };
    const document = handle("data/runs.csv", "a;b\n1;2\n", 2900, { format: "csv", facts });
    assert.deepEqual(csv.describe(document), {
      kind: "3 × 2 · CSV",
      size: "3 rows, 2 columns, 2.9 kB",
      text: "UTF-8, semicolon, LF",
    });
  });
});

describe("Open as", () => {
  const ids = (path: string, format: string) =>
    choicesFor({ path, format } as Parameters<typeof choicesFor>[0]).map((viewer) => viewer.id);
  it("an image opens as text only when it is an SVG", () => {
    assert.deepEqual(ids("figures/setup.png", "image"), ["image", "facts"]);
    assert.deepEqual(ids("figures/setup.svg", "image"), ["image", "text"]);
  });
  it("a table opens as text too", () => {
    assert.deepEqual(ids("data/coupons.csv", "csv"), ["csv", "text"]);
  });
});

describe("the indentation of a text", () => {
  it("is a tab, four spaces or two, by its first indented lines", () => {
    assert.equal(indentOf("a\n\tb\n"), "tab");
    assert.equal(indentOf("def f():\n    return 1\n        x\n"), 4);
    assert.equal(indentOf("a:\n  b: 1\n    c\n"), 2);
    assert.equal(indentOf("nothing\nindented\n"), 2);
  });
});
