import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDF_FRAGMENT_SPEC } from "@kinquiria/core";
import { checkPdfLocator } from "./pdf.js";
import { pdfWithSigns } from "./pdf-signs-test-support.js";
import { readPdfPages } from "./pdfjs-page-text.js";
import { firstPdfjsTextExtractor, pdfjsTextExtractor } from "./pdfjs-text.js";

const PAGE = [
  "According to the well-known model, a slope of −0.37 ± 0.06 was",
  "found (p < 0.05) in 26 samples, 3/",
  "4 of them from the well-",
  "posed problem, accord-",
  "ing to the authors.",
];
const read = readPdfPages(pdfWithSigns([PAGE, ["Another page, of 20 samples."]]));

/** How the check of a quote on the first page ends. */
async function check(exact: string) {
  const pdf = await read;
  return checkPdfLocator(
    {
      assetId: pdf.assetId,
      selectors: [
        { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: "page=1" },
        { type: "TextQuoteSelector", exact },
      ],
    },
    { ...pdf, selected: [], reader: "pdfjs" },
  ).outcome;
}

describe("a paper whose font of signs names them wrongly", () => {
  it("gives the signs the page shows, and what the PDF says beside them", async () => {
    const [first, second] = (await read).pages;
    assert.match(
      first?.text ?? "",
      /slope of −0\.37 ± 0\.06 was\nfound \(p < 0\.05\) in 26 samples, 3\/4 of/,
    );
    assert.match(first?.before?.at(-1) ?? "", /slope of 20\.37 6 0\.06 was/);
    assert.equal(second !== undefined && "named" in second, false);
  });

  it("finds a quote of now, and one taken before with the wrong signs or with the end of the line in it", async () => {
    for (const quote of [
      "a slope of −0.37 ± 0.06 was found (p < 0.05)",
      "a slope of − 0.37 ± 0.06",
      "a slope of 20.37 6 0.06 was found (p , 0.05)",
      "3/4 of them",
      "3/ 4 of them",
      "problem, according to",
      "problem, accord-ing to",
      "problem, accord- ing to",
      "problem, accord-\ning to",
      "the well-posed problem",
      "the well- posed problem",
    ])
      assert.equal(await check(quote), "pass", quote);
  });

  it("does not find another number, nor another sign", async () => {
    for (const quote of [
      "a slope of 0.37",
      "a slope of +0.37",
      "a slope of −0.38",
      "(p > 0.05)",
      "34 of them",
    ])
      assert.notEqual(await check(quote), "pass", quote);
  });

  it("indexes the same signs, joins only a word the document has whole, and can still make the text of before", async () => {
    const bytes = pdfWithSigns([PAGE]);
    const now = await pdfjsTextExtractor.extract(bytes);
    const before = await firstPdfjsTextExtractor.extract(bytes);
    assert.ok("text" in now && "text" in before);
    assert.match(
      now.text,
      /slope of −0\.37 ± 0\.06 was found \(p < 0\.05\) in 26 samples, 3\/4 of/,
    );
    assert.match(now.text, /well-posed problem, according to the authors/);
    assert.match(
      before.text,
      /slope of 20\.37 6 0\.06 was found \(p , 0\.05\) in 26 samples, 3\/ 4 of/,
    );
    assert.match(before.text, /wellposed problem, according to/);
  });
});
