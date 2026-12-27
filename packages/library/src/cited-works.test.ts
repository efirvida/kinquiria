import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { citedAbout, type IndexInput, openRetrievalIndex, syncRetrievalIndex } from "./index.js";

const home = mkdtempSync(join(tmpdir(), "cited-"));
after(() => rmSync(home, { recursive: true, force: true }));

function paper(sourceId: string, title: string, references: readonly string[]): IndexInput {
  let text = "";
  const blocks = [
    {
      section: "Introduction",
      text: "Fatigue of blades is studied here with coupons and with models of the root.",
    },
    ...references.map((reference) => ({ section: "References", text: reference })),
  ].map(({ section, text: words }) => {
    if (text !== "") text += "\n\n";
    const start = text.length;
    text += words;
    return { kind: "paragraph", section, text: words, start, end: text.length };
  });
  const textHash = `sha256:${createHash("sha256").update(text).digest("hex")}`;
  return {
    sourceId,
    title,
    extracted: { status: "extracted", extractor: "test@1", text, textHash, blocks },
  };
}

it("names the works that the library cites about a question, who cites them, and those that it has", async () => {
  const index = await openRetrievalIndex(join(home, "a.sqlite"));
  try {
    syncRetrievalIndex(index, [
      paper("S-1", "Fatigue of blades", [
        "[1] A. Okonkwo. Moisture effects on the shear strength of epoxy joints. Composites, 2017. [2] L. Brandt. Size effects in adhesive joints. 2021.",
        "Moreau, J. 2015. A survey of wind turbines. Energy.",
      ]),
      paper("S-2", "Size effects in adhesive joints", [
        "Okonkwo, A. (2017). Moisture effects on the shear strength of epoxy joints. Composites 12.",
      ]),
    ]);
    const cited = citedAbout(index, ["How does moisture change the shear strength of epoxy?"]);
    assert.equal(cited.length, 1);
    assert.match(cited[0]?.text ?? "", /^Okonkwo, A\. \(2017\)\. Moisture effects/);
    assert.deepEqual(cited[0]?.citedBy, ["S-1", "S-2"]);
    assert.equal(cited[0]?.held, undefined);
    assert.equal(citedAbout(index, ["size effects of adhesive joints"])[0]?.held, "S-2");
    assert.deepEqual(citedAbout(index, ["How deep is the Mariana trench?"]), []);
    assert.deepEqual(
      citedAbout(index, ["energy of tides"]),
      [],
      "one word in common is not enough",
    );
  } finally {
    index.close();
  }
});
