import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type DrawnPage, joinLines, lineBreak, PdfSigns, wordsPrinted } from "./pdf-text.js";

const OPS = {
  save: 1,
  restore: 2,
  setFont: 3,
  showText: 4,
  showSpacedText: 5,
  nextLineShowText: 6,
};
const BAR = [0, 0.71, 0.3, 1, 0.71, 0.346, 1, 0.12, 0.346, 1, 0.12, 0.3, 4];
const text = (str: string, fontName: string) => ({ str, fontName });

/** What the page draws: each piece with its font, whose glyphs of `outlines` have an outline. */
const drawing = (
  pieces: readonly (readonly [string, string])[],
  outlines: Readonly<Record<string, readonly number[]>>,
): DrawnPage => ({
  items: pieces.map(([str, font]) => text(str, font)),
  list: {
    fnArray: pieces.flatMap(() => [OPS.setFont, OPS.showText]),
    argsArray: pieces.flatMap(([str, font]) => [
      [font, 10],
      [[...str].map((sign) => ({ unicode: sign, fontChar: sign }))],
    ]),
  },
  objects: { has: (id) => id in outlines, get: (id) => ({ path: outlines[id] }) },
});

describe("PdfSigns", () => {
  it("gives the sign that the page shows, only in the font that names it wrongly, and looks at a page once", async () => {
    const signs = new PdfSigns(OPS);
    const items = [text("a slope of ", "words"), text("2", "signs"), text("0.27", "words")];
    let looked = 0;
    const draw = async () => {
      looked++;
      return drawing(
        [
          ["a slope of ", "words"],
          ["2", "signs"],
          ["0.27", "words"],
        ],
        { signs_path_2: BAR },
      );
    };
    const right = await signs.right(items, draw);
    assert.deepEqual(
      right.map(({ str }) => str),
      ["a slope of ", "−", "0.27"],
    );
    assert.deepEqual(
      (await signs.right([text("2", "signs")], draw)).map(({ str }) => str),
      ["−"],
    );
    assert.equal(looked, 1);
  });

  it("reads the outlines of another reading of the file, where the fonts have other names", async () => {
    const right = await new PdfSigns(OPS).right([text("2", "g_d0_f7")], async () =>
      drawing([["2", "g_d1_f1"]], { g_d1_f1_path_2: BAR }),
    );
    assert.equal(right[0]?.str, "−");
  });

  it("does not look at a page of words, of letters or of signs with their names, and gives the same list", async () => {
    const items = [
      text("In 2013, 26 samples", "words"),
      text("x", "italic"),
      text("−", "signs"),
      {},
    ];
    const right = await new PdfSigns(OPS).right(items, async () =>
      assert.fail("nothing to look at"),
    );
    assert.equal(right, items);
  });

  it("keeps a real digit of a font of digits, and a name that two different glyphs have", async () => {
    const digits = [text("2", "digits")];
    const once = async () => drawing([["2", "digits"]], {});
    assert.equal(await new PdfSigns(OPS).right(digits, once), digits);
    const page = drawing([["2", "signs"]], { signs_path_2: BAR });
    const both = async (): Promise<DrawnPage> => ({
      ...page,
      list: {
        fnArray: [OPS.setFont, OPS.showText],
        argsArray: [
          ["signs", 10],
          [
            [
              { unicode: "2", fontChar: "2" },
              { unicode: "2", fontChar: "b" },
            ],
          ],
        ],
      },
    });
    assert.equal((await new PdfSigns(OPS).right([text("2", "signs")], both))[0]?.str, "2");
  });
});

describe("the end of a line", () => {
  it("is a space, but after a hyphen or a slash that goes on", () => {
    assert.equal(lineBreak("the mean", "life"), " ");
    assert.equal(lineBreak("accord-", "ing"), "");
    assert.equal(lineBreak("3/", "4"), "");
    assert.equal(lineBreak("10–", "20"), "");
    assert.equal(lineBreak("the mean -", "which"), " ");
    assert.equal(lineBreak("pre-", "and post-test"), " ");
    assert.equal(lineBreak("x =", "−5"), " ");
  });

  it("keeps the hyphen, unless the document has the whole word", () => {
    const printed = wordsPrinted(["According to the", "inter-", "national well-known"]);
    assert.equal(joinLines("accord-", "ing to"), "accord-ing to");
    assert.equal(joinLines("accord-", "ing to", printed), "according to");
    assert.equal(joinLines("well-", "known", printed), "well-known");
    assert.equal(joinLines("the inter-", "national", printed), "the inter-national");
    assert.equal(joinLines("Kolmogorov-", "Smirnov", printed), "Kolmogorov-Smirnov");
    assert.equal(joinLines("one", "two", printed), "one two");
  });
});
