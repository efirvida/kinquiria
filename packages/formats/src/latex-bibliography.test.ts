import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bibliographyPlace } from "./latex-bibliography.js";

const after = (text: string) => {
  const place = bibliographyPlace(text);
  return place && text.slice(0, place.offset) + place.text + text.slice(place.offset);
};
const doc = (rest: string) => `\\begin{document}\nA.\n${rest}\\end{document}\n`;

describe("bibliographyPlace", () => {
  it("adds the file of the application to the one the manuscript names", () => {
    assert.equal(after(doc("\\bibliography{mine}\n")), doc("\\bibliography{mine,refs}\n"));
    assert.equal(
      after("\\addbibresource{mine.bib}\n"),
      "\\addbibresource{mine.bib}\n\\addbibresource{refs.bib}\n",
    );
  });

  it("writes the bibliography of a manuscript that has none", () => {
    assert.equal(after(doc("")), doc("\\bibliographystyle{plain}\n\\bibliography{refs}\n\n"));
    assert.equal(
      after(doc("\\bibliographystyle{apalike}\n% \\bibliography{old}\n")),
      doc("\\bibliographystyle{apalike}\n% \\bibliography{old}\n\\bibliography{refs}\n\n"),
    );
  });

  it("adds nothing when it is named, when the list is written by hand, or in a part of a manuscript", () => {
    for (const text of [
      doc("\\bibliography{refs}\n"),
      doc("\\bibliography{mine,./refs.bib}\n"),
      doc("\\begin{thebibliography}{9}\\end{thebibliography}\n"),
      "\\section{Methods}\n",
    ])
      assert.equal(bibliographyPlace(text), undefined);
  });
});
