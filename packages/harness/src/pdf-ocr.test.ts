import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  type OcrEngine,
  ocrPages,
  parsePdfOcr,
  pdfOcrExtractor,
  type RecognisedPage,
  readScan,
  serializePdfOcr,
} from "./pdf-ocr.js";
import { pdfWithSigns } from "./pdf-signs-test-support.js";

const SIZE = 10;
const WORD = SIZE * 0.5;
/** A line of words as Tesseract gives them: each box is as tall as its letters. */
const line = (text: string, x: number, y: number, size = SIZE, confidence = 0.95) => {
  let at = x;
  const words = text.split(" ").map((word) => {
    const placed = { text: word, x: at, y, width: word.length * WORD, height: size * 0.74 };
    at += placed.width + size * 0.3;
    return placed;
  });
  return { text, x, y, width: at - x, height: size * 0.74, confidence, words };
};
const page = (...textItems: ReturnType<typeof line>[]): RecognisedPage => ({
  pageNum: 1,
  width: 612,
  height: 792,
  textItems,
});
const textOf = (pages: readonly RecognisedPage[]) =>
  ocrPages(pages).flatMap(({ lines }) => lines.map(({ text }) => text));

test("two columns are read one after the other", () => {
  const left = ["The load was held", "for ten days at", "a steady level of", "half the strength."];
  const right = [
    "No joint broke in",
    "that time and the",
    "strain rose slowly",
    "with the logarithm.",
  ];
  const mixed = left.flatMap((text, at) => [
    line(text, 60, 100 + at * 13),
    line(right[at] ?? "", 330, 100 + at * 13),
  ]);
  assert.deepEqual(textOf([page(...mixed)]), [...left, ...right]);
});

test("a line keeps its place, its size and how sure the program was", () => {
  const [read] = ocrPages([page(line("Held for ten days", 72, 120, SIZE, 0.6))]);
  const [first] = read?.lines ?? [];
  assert.equal(first?.text, "Held for ten days");
  assert.equal(first?.x, 72);
  assert.equal(first?.confidence, 0.6);
  assert.ok(Math.abs((first?.height ?? 0) - SIZE) < 1.5);
  assert.ok(Math.abs((first?.y ?? 0) - 120) < 2);
});

test("the pages are read a few at a time, and what is kept gives the same text again", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scan-"));
  try {
    const file = join(dir, "scan.pdf");
    await writeFile(file, pdfWithSigns(Array.from({ length: 6 }, () => ["x"])));
    const asked: (readonly number[])[] = [];
    const engine: OcrEngine = {
      version: "A stand-in",
      recognise: async ({ pages }) => {
        asked.push(pages);
        return pages.map((pageNum) => ({
          ...page(line(`Held for ${pageNum} days`, 72, 120)),
          pageNum,
        }));
      },
    };
    const said: string[] = [];
    const request = {
      file,
      language: "eng",
      data: dir,
      dataName: "data 1",
      signal: new AbortController().signal,
      progress: (done: number, total: number) => said.push(`${done}/${total}`),
    };
    await assert.rejects(readScan(engine, request), /data of the language eng are not/);
    assert.equal(asked.length, 0, "the program would fetch them by itself");
    await writeFile(join(dir, "eng.traineddata"), "");
    const ocr = await readScan(engine, request);
    assert.deepEqual(asked, [
      [1, 2, 3, 4],
      [5, 6],
    ]);
    assert.deepEqual(said, ["0/6", "4/6", "6/6"]);
    const bytes = serializePdfOcr(ocr);
    assert.deepEqual(parsePdfOcr(bytes), ocr);
    const text = await pdfOcrExtractor.extract(bytes);
    assert.ok("text" in text);
    assert.match(text.text, /Held for 1 days[\s\S]*Held for 6 days/);
    assert.deepEqual(await pdfOcrExtractor.extract(Buffer.from("{}")), {
      reason: "not a reading of a scan",
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a reading that is stopped ends at once, with the program still at work", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scan-"));
  try {
    const file = join(dir, "scan.pdf");
    await writeFile(file, pdfWithSigns([["x"]]));
    await writeFile(join(dir, "eng.traineddata"), "");
    const controller = new AbortController();
    const reading = readScan(
      { version: "Never ends", recognise: () => new Promise(() => {}) },
      {
        file,
        language: "eng",
        data: dir,
        dataName: "data 1",
        signal: controller.signal,
        progress: () => controller.abort(new Error("stopped")),
      },
    );
    await assert.rejects(reading, /stopped/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
