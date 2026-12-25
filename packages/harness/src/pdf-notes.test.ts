import assert from "node:assert/strict";
import { test } from "node:test";
import { pdfMoment, readPdfNotes } from "./pdf-notes.js";
import { annotatedPdf } from "./pdf-notes-test-support.js";

const words = (text: string) => text.split(" ");

test("marks say their words and those around them; notes the line or the figure they are beside", async () => {
  const notes = await readPdfNotes(
    annotatedPdf([
      {
        lines: [
          [72, 700, "Bonded joints see variable load-"],
          [72, 686, "ing in service. Across 48 coupons the mean"],
          [72, 672, "life to failure rose to 231 400 cycles."],
          [72, 300, "Figure 1: Life of the coupons by batch."],
        ],
        notes: [
          {
            on: "48 coupons",
            author: "Ines Karlsson",
            text: "Table 2 lists 46.",
            at: "D:20261025101500+02'00'",
          },
          { answers: 0, author: "Tom\\341s", text: "Before exclusions." },
          { point: [150, 684], subtype: "Caret", author: "Ines Karlsson", text: "use." },
          { on: "service.", group: 2, subtype: "StrikeOut" },
          { on: "Bonded", subtype: "Underline" },
          { point: [560, 674], text: "How many decimals?", subtype: "Text" },
          {
            point: [300, 450],
            text: "The axis has no units.",
            subtype: "Text",
            author: "Ines Karlsson",
          },
          { point: [300, 450], subtype: "Ink" },
          { point: [300, 450], subtype: "Link", text: "not a note" },
        ],
      },
      { lines: [[72, 700, "A second page."]], notes: [] },
      {
        lines: [
          [72, 700, "load-"],
          [72, 686, "ing twice"],
        ],
        notes: [{ on: "load-", text: "Cut." }],
      },
    ]),
  );
  assert.deepEqual(
    notes.map(({ page, author, at, text, mark, on, passage, answers }) => ({
      page,
      author,
      ...(at ? { at } : {}),
      text,
      mark,
      ...(on ? { on } : {}),
      ...(passage ? { words: passage.words.join(" ") } : {}),
      ...(answers.length ? { answers } : {}),
    })),
    [
      {
        page: 1,
        author: "Ines Karlsson",
        at: "2026-10-25T08:15:00.000Z",
        text: "Table 2 lists 46.",
        mark: "highlight",
        words: "48 coupons",
        answers: [{ author: "Tomás", text: "Before exclusions." }],
      },
      { page: 1, author: "Ines Karlsson", text: "use.", mark: "strike", words: "service." },
      { page: 1, author: "", text: "", mark: "highlight", words: "Bonded" },
      {
        page: 1,
        author: "",
        text: "How many decimals?",
        mark: "note",
        words: "life to failure rose to 231 400 cycles.",
      },
      {
        page: 1,
        author: "Ines Karlsson",
        text: "The axis has no units.",
        mark: "note",
        on: "Figure 1",
      },
      { page: 3, author: "", text: "Cut.", mark: "highlight", words: "loading" },
    ],
  );
  assert.deepEqual(
    notes[0]?.passage?.before,
    words("Bonded joints see variable loading in service. Across"),
  );
  assert.deepEqual(
    notes[0]?.passage?.after,
    words("the mean life to failure rose to 231 400 cycles. Figure 1:"),
  );
});

test("a file that is no PDF, or that stands for something else, is refused; dates are read as they are written", async () => {
  await assert.rejects(readPdfNotes(Buffer.from("hello")), /not a PDF/);
  await assert.rejects(readPdfNotes(Buffer.from("%PDF-1.4\nnothing")));
  await assert.rejects(
    readPdfNotes(annotatedPdf([{ lines: [], notes: [] }]), AbortSignal.abort()),
    /too long/,
  );
  assert.equal(pdfMoment("D:20261025"), "2026-10-25T00:00:00.000Z");
  assert.equal(pdfMoment("D:20261025101500Z00'00'"), "2026-10-25T10:15:00.000Z");
  assert.equal(pdfMoment("yesterday"), undefined);
  assert.equal(pdfMoment("D:20269999"), undefined);
});
