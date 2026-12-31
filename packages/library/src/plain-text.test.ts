import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ingestProviderJson, PROVIDER } from "./adapters.js";
import { abstractText, mended, plainText } from "./plain-text.js";

describe("plainText", () => {
  it("takes away the marks of the publisher and keeps the words apart", () => {
    assert.equal(
      plainText(
        "<jats:title>Abstract</jats:title><jats:p>Rate scales as <jats:italic>M</jats:italic><jats:sup>3/4</jats:sup> &amp; more.</jats:p>\n  <jats:p>Second.</jats:p>",
      ),
      "Abstract\nRate scales as M3/4 & more.\nSecond.",
    );
    assert.equal(plainText("<i>Homo</i> &lt; 5 kg"), "Homo < 5 kg");
    assert.equal(
      plainText("mitochondrial DNA in<i>Parus</i>and its relevance"),
      "mitochondrial DNA in Parus and its relevance",
    );
    assert.equal(
      plainText("the <i>n</i>th <i>P</i>-value, CO<sub>2</sub>"),
      "the nth P-value, CO2",
    );
  });

  it("leaves alone what only looks like a mark", () => {
    for (const text of ["p <0.05 and n> 3", "a < b > c", "AT&T", "Two  spaces\n and a line"])
      assert.equal(plainText(text), text);
  });

  it("is what an entry says, and what was received is kept", () => {
    const item = {
      DOI: "10.1000/x",
      title: ["Scaling of <i>M</i> &amp; rate"],
      abstract: "<jats:p>Analysis.</jats:p>",
    };
    const { entries } = ingestProviderJson(JSON.stringify({ message: { items: [item] } }), {
      provider: PROVIDER.crossref,
    });
    assert.equal(entries[0]?.fields.title, "Scaling of M & rate");
    assert.equal(entries[0]?.fields.abstract, "Analysis.");
    assert.match(entries[0]?.raw ?? "", /<jats:p>/);
  });

  it("takes the heading that a source glued to the first word of an abstract, and no other word", () => {
    assert.equal(abstractText("AbstractMany attempts"), "Many attempts");
    assert.equal(abstractText("ABSTRACTThe scaling"), "The scaling");
    assert.equal(abstractText("<jats:title>Abstract</jats:title><jats:p>Many"), "Many");
    for (const whole of ["Abstract algebra is", "Abstraction helps", "ABSTRACTIONS OF"])
      assert.equal(abstractText(whole), whole);
  });
});

describe("mended", () => {
  it("puts back the letters of a text saved in the wrong encoding, in every part of a record", () => {
    const authors = [{ given: "Ã\u0081ngel", family: "LÃ³pez-Urrutia", sequence: 2 }];
    assert.deepEqual(mended({ authors }), {
      authors: [{ given: "Ángel", family: "López-Urrutia", sequence: 2 }],
    });
    assert.equal(
      mended("Itâ€™s 25 Â°C, KozÅ‚owski and GarcÃ\u00ADa"),
      "It’s 25 °C, Kozłowski and García",
    );
  });
  it("leaves every other text as it is", () => {
    for (const text of [
      "López",
      "«MANHû",
      "“AMANHÔ",
      "12 Å²",
      "Ø² of 3 mm",
      "Straße §3",
      "MÜNCHEN",
      "naïve",
    ])
      assert.equal(mended(text), text);
  });
  it("mends the authors of a record of Crossref", () => {
    const item = { DOI: "10.1000/x", title: ["T"], author: [{ given: "J.", family: "MÃ¼ller" }] };
    const { entries } = ingestProviderJson(JSON.stringify({ message: { items: [item] } }), {
      provider: PROVIDER.crossref,
    });
    assert.match(JSON.stringify(entries[0]?.fields.authors), /Müller/);
  });
});
