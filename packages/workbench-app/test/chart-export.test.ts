import assert from "node:assert/strict";
import { test } from "node:test";
import { csvOf, fileStem, pdfOf, plainColour, wrapText } from "../src/renderer/ui/chart-export.ts";

test("the numbers of a chart go to CSV under its caption, with quotes and commas kept", () => {
  assert.equal(
    csvOf("Venues. 4 of 5 works", { head: ["Name", "Works"], rows: [['The "Journal", new', 4]] }),
    '# Venues. 4 of 5 works\n"Name","Works"\n"The ""Journal"", new","4"\n',
  );
});

test("a caption is broken between words", () => {
  assert.deepEqual(wrapText("one two three four", 9), ["one two", "three", "four"]);
  assert.deepEqual(wrapText("", 9), []);
});

test("a chart's name makes a file name in any language", () => {
  assert.equal(fileStem("Publications per year"), "publications-per-year");
  assert.equal(fileStem("Países de los autores?"), "países-de-los-autores");
});

test("the PDF is one page of the size of the picture, and its table says where each object starts", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const file = pdfOf(jpeg, { width: 200, height: 100 }, { width: 400, height: 200 });
  const text = Buffer.from(file).toString("latin1");
  assert.match(text, /^%PDF-1\.4/);
  assert.match(text, /\/MediaBox \[0 0 200 100\]/);
  assert.match(text, /\/Width 400 \/Height 200/);
  const xref = Number(/startxref\n(\d+)/.exec(text)?.[1]);
  assert.equal(text.slice(xref, xref + 4), "xref");
  const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
  assert.equal(offsets.length, 5);
  offsets.forEach((at, index) => {
    assert.equal(text.slice(at, at + 7), `${index + 1} 0 obj`);
  });
});

test("a mixed colour is written so that any program reads it", () => {
  assert.equal(plainColour("color(srgb 0.5 0 1)"), "rgb(128, 0, 255)");
  assert.equal(plainColour("color(srgb 0.2 0.4 1.02 / 0.5)"), "rgb(51, 102, 255)");
  assert.equal(plainColour("rgb(1, 2, 3)"), "rgb(1, 2, 3)");
});
