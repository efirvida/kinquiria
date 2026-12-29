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

describe("a sign without a name", () => {
  // Outlines of the fonts of real papers, with round ends.
  const MINUS = [
    0, 0.11, 0.27, 2, 0.11, 0.27, 0.08, 0.27, 0.08, 0.25, 2, 0.08, 0.23, 0.1, 0.23, 0.11, 0.23, 1,
    0.66, 0.23, 2, 0.67, 0.23, 0.69, 0.23, 0.69, 0.25, 2, 0.69, 0.27, 0.66, 0.27, 0.66, 0.27, 4,
  ];
  const AT_MOST = [
    0, 0.1, 0.37, 2, 0.09, 0.36, 0.08, 0.36, 0.08, 0.35, 2, 0.08, 0.33, 0.09, 0.33, 0.1, 0.32, 1,
    0.65, 0.06, 2, 0.66, 0.06, 0.67, 0.06, 0.67, 0.06, 2, 0.68, 0.06, 0.69, 0.07, 0.69, 0.08, 2,
    0.69, 0.09, 0.68, 0.1, 0.67, 0.1, 1, 0.14, 0.35, 1, 0.67, 0.59, 2, 0.68, 0.6, 0.69, 0.6, 0.69,
    0.61, 2, 0.69, 0.62, 0.68, 0.63, 0.67, 0.63, 2, 0.67, 0.63, 0.66, 0.63, 0.65, 0.63, 4, 0, 0.11,
    -0.1, 2, 0.1, -0.1, 0.08, -0.1, 0.08, -0.12, 2, 0.08, -0.14, 0.1, -0.14, 0.11, -0.14, 1, 0.66,
    -0.14, 2, 0.67, -0.14, 0.69, -0.14, 0.69, -0.12, 2, 0.69, -0.1, 0.67, -0.1, 0.66, -0.1, 4,
  ];
  const CEDILLA = [0, 0.2, 0, 2, 0.4, 0, 0.4, -0.2, 0.2, -0.2, 1, 0.2, -0.15, 4];

  it("is read by its shape, in a font of words too, and what is not known is said to be missing", async () => {
    const piece = "was \u000138.2% (P \u0002 0.05) \u0003";
    const page = async () =>
      drawing([[piece, "words"]], {
        "words_path_\u0001": MINUS,
        "words_path_\u0002": AT_MOST,
        "words_path_\u0003": CEDILLA,
      });
    const right = await new PdfSigns(OPS).right([text(piece, "words")], page);
    assert.equal(right[0]?.str, "was −38.2% (P ≤ 0.05) �");
    const none = async () => drawing([[piece, "words"]], {});
    const blind = await new PdfSigns(OPS).right([text(piece, "words")], none);
    assert.equal(blind[0]?.str, "was �38.2% (P � 0.05) �");
  });

  it("stays as it was for the versions of the reader that did not know it", async () => {
    const items = [text("was \u000138.2%", "words")];
    const signs = new PdfSigns(OPS, { unnamed: false });
    assert.equal(await signs.right(items, async () => assert.fail("nothing to look at")), items);
  });
});

describe("a font of formulas", () => {
  const POINT = [0, 0.1, 0, 1, 0.2, 0, 1, 0.2, 0.1, 1, 0.1, 0.1, 4];
  const PLUS = [
    [0.39, 0.23],
    [0.43, 0.23],
    [0.43, 0.4],
    [0.71, 0.4],
    [0.71, 0.44],
    [0.43, 0.44],
    [0.43, 0.61],
    [0.39, 0.61],
    [0.39, 0.44],
    [0.12, 0.44],
    [0.12, 0.4],
    [0.39, 0.4],
  ].flatMap((at, i) => [i === 0 ? 0 : 1, ...at]);
  const SLASH = [0, 0.06, -0.2, 1, 0.1, -0.2, 1, 0.44, 0.75, 1, 0.4, 0.75, 4];

  it("gives its point, slash and plus, and what was read before for a quote taken then", async () => {
    const items = [text("0", "words"), text(":", "signs"), text("85 = 3", "words")];
    const more = [text("=", "signs"), text("z", "signs"), text("of the mean z", "words")];
    const page = [...items, ...more];
    let drawn = 0;
    const draw = async () => {
      drawn++;
      return drawing(
        page.map(({ str, fontName }) => [str, fontName] as const),
        { "signs_path_:": POINT, "signs_path_=": SLASH, signs_path_z: PLUS },
      );
    };
    const said = (all: readonly { readonly str: string }[]) => all.map(({ str }) => str).join("");
    const read = await new PdfSigns(OPS).readings(page, draw);
    assert.equal(said(read.items), "0.85 = 3/+of the mean z");
    assert.deepEqual(read.before.map(said), ["0:85 = 3=zof the mean z"]);
    assert.equal(drawn, 1);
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
