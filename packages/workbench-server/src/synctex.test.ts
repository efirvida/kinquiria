/** SyncTeX read from a file that pdfTeX wrote for `fixtures/synctex/main.tex`; the places were checked against the text of its PDF. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { forward, inputOf, inverse, parseSyncTex } from "./synctex.js";

const sync = parseSyncTex(
  readFileSync(
    fileURLToPath(new URL("../src/fixtures/synctex/main.synctex", import.meta.url)),
    "utf8",
  ),
);
const near = (value: number | undefined, wanted: number, by = 2) =>
  assert.ok(
    value !== undefined && Math.abs(value - wanted) <= by,
    `${value} is not near ${wanted}`,
  );

test("the file names its sources and its pages, and a source is found by its path or the end of it", () => {
  assert.equal(sync.pages, 2);
  assert.equal(sync.inputs.get(1), "/work/./main.tex");
  assert.equal(inputOf(sync, "/work/main.tex"), 1);
  assert.equal(inputOf(sync, "main.tex"), 1);
  assert.equal(inputOf(sync, "./part.tex"), 5);
  assert.equal(inputOf(sync, "other.tex"), undefined);
  // The end of a name is not the end of a path.
  assert.equal(inputOf(sync, "n.tex"), undefined);
});

test("a line of the source is found on its page, in every line of the page it runs over", () => {
  // The first words of a paragraph, from the left edge of the text.
  const first = forward(sync, "main.tex", 4);
  assert.equal(first?.line, 4);
  assert.equal(first?.rects.length, 1);
  assert.equal(first?.rects[0]?.page, 1);
  near(first?.rects[0]?.x, 134);
  near(first?.rects[0]?.y, 150);
  near(first?.rects[0]?.height, 9);
  // The next line of the source goes on in the same line of the page, and over two more.
  const second = forward(sync, "main.tex", 5);
  assert.deepEqual(
    second?.rects.map((rect) => Math.round(rect.y)),
    [150, 162, 174],
  );
  near(second?.rects[0]?.x, (first?.rects[0]?.x ?? 0) + (first?.rects[0]?.width ?? 0));
  near(second?.rects[1]?.x, 134);
  // A file that is read from another one, in the middle of a line of the page.
  const part = forward(sync, "part.tex", 1);
  assert.equal(part?.rects.length, 1);
  near(part?.rects[0]?.x, 371, 4);
  near(part?.rects[0]?.y, 186);
  // The second page.
  assert.deepEqual(
    forward(sync, "main.tex", 20)?.rects.map((rect) => rect.page),
    [2],
  );
  // A row of a table.
  near(forward(sync, "main.tex", 14)?.rects[0]?.y, 260);
});

test("a line with nothing of its own answers with the nearest that has, the one after first", () => {
  // The preamble, the line that reads another file, and a line of a table that prints nothing.
  assert.equal(forward(sync, "main.tex", 1)?.line, 3);
  assert.equal(forward(sync, "main.tex", 8)?.line, 9);
  assert.equal(forward(sync, "main.tex", 12)?.line, 11);
  assert.equal(forward(sync, "part.tex", 2)?.line, 3);
  assert.equal(forward(sync, "main.tex", 400), undefined);
  assert.equal(forward(sync, "main.tex", 60, 40)?.line, 23);
  assert.equal(forward(sync, "other.tex", 1), undefined);
});

test("a place of a page says its file and its line, also beside the text", () => {
  const at = (page: number, x: number, y: number) => {
    const found = inverse(sync, page, x, y);
    return found === undefined ? undefined : `${found.file}:${found.line}`;
  };
  assert.equal(at(1, 137, 155), "/work/main.tex:4");
  assert.equal(at(1, 420, 155), "/work/main.tex:5");
  assert.equal(at(1, 300, 166), "/work/main.tex:5");
  assert.equal(at(1, 150, 190), "/work/main.tex:7");
  assert.equal(at(1, 420, 190), "/work/part.tex:1");
  assert.equal(at(1, 150, 203), "/work/part.tex:3");
  assert.equal(at(1, 142, 266), "/work/main.tex:14");
  assert.equal(at(1, 142, 278), "/work/main.tex:15");
  assert.equal(at(2, 137, 155), "/work/main.tex:20");
  assert.equal(at(2, 150, 166), "/work/main.tex:22");
  // In the margin, the line of text at that height.
  assert.equal(at(1, 10, 155), "/work/main.tex:4");
  assert.equal(at(1, 580, 155), "/work/main.tex:5");
  assert.equal(at(3, 100, 100), undefined);
});

test("a file with other units, or cut short, is read as far as it goes", () => {
  const small = parseSyncTex(
    [
      "SyncTeX Version:1",
      "Input:1:/w/a.tex",
      "Output:pdf",
      "Magnification:2000",
      "Unit:2",
      "X Offset:0",
      "Y Offset:0",
      "Content:",
      "{1",
      "[1,1:0,0:0,0,0",
      "(1,3:6578176,13156352:13156352,657818,0",
      "x1,2:9867264,13156352",
      "something new",
      "x1,3:13156352,13156352",
    ].join("\n"),
  );
  // 6578176 sp, twice for the unit and twice for the magnification, are 400 points.
  const found = forward(small, "a.tex", 2);
  near(found?.rects[0]?.x, 400, 0.01);
  near(found?.rects[0]?.width, 200, 0.01);
  near(found?.rects[0]?.y, 760, 0.01);
  assert.deepEqual(inverse(small, 1, 700, 795), { file: "/w/a.tex", line: 3 });
  assert.deepEqual(parseSyncTex("not a synctex file").rows, []);
});
