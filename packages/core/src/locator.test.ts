import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator } from "./locator.js";
import {
  countQuoteMatches,
  decideLocatorValidity,
  FRAGMENT_SPEC,
  PDF_FRAGMENT_SPEC,
  QUOTE_MATCH_THRESHOLD,
  QUOTE_MATCH_VERSION,
  validateLocator,
} from "./locator.js";

function validLocator(overrides: Partial<Locator> = {}): unknown {
  return {
    assetId: "sha256:9f2c",
    selectors: [
      {
        type: "FragmentSelector",
        conformsTo: PDF_FRAGMENT_SPEC,
        value: "page=12&viewrect=56,90,240,48",
      },
      {
        type: "TextQuoteSelector",
        exact: "the bathe method",
        prefix: "we show that ",
        suffix: " is stable",
      },
    ],
    ...overrides,
  };
}

describe("validateLocator", () => {
  it("accepts a structural address with a quote payload", () => {
    assert.deepEqual(validateLocator(validLocator()), []);
  });

  it("accepts a structural address without any quote", () => {
    const locator = validLocator({
      selectors: [{ type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: "page=3" }],
    });
    assert.deepEqual(validateLocator(locator), []);
  });

  it("rejects a non-object", () => {
    assert.deepEqual(
      validateLocator("p. 4").map((p) => p.path),
      ["$"],
    );
  });

  it("rejects a quote without a structural address: the quote is evidence, not an address", () => {
    const problems = validateLocator(
      validLocator({ selectors: [{ type: "TextQuoteSelector", exact: "the bathe method" }] }),
    );
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.selectors"],
    );
  });

  it("rejects a fragment without a positive page", () => {
    for (const value of ["viewrect=1,2,3,4", "page=0", "page=two"]) {
      const problems = validateLocator(
        validLocator({
          selectors: [{ type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value }],
        }),
      );
      assert.deepEqual(
        problems.map((p) => p.path),
        ["$.selectors[0].value"],
        value,
      );
    }
  });

  it("rejects a fragment that does not conform to the PDF fragment specification", () => {
    const problems = validateLocator(
      validLocator({
        selectors: [
          {
            type: "FragmentSelector",
            conformsTo: "http://example.org/other",
            value: "page=3",
          } as never,
        ],
      }),
    );
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.selectors[0].conformsTo", "$.selectors"],
    );
  });

  it("rejects a text position that does not name the text representation it indexes", () => {
    const problems = validateLocator(
      validLocator({
        selectors: [
          { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: "page=12" },
          { type: "TextPositionSelector", start: 10, end: 40 } as never,
        ],
      }),
    );
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.selectors[1].representation"],
    );
  });

  it("rejects an empty or inverted text position", () => {
    const problems = validateLocator(
      validLocator({
        selectors: [
          { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: "page=12" },
          {
            type: "TextPositionSelector",
            start: 40,
            end: 40,
            representation: { assetId: "sha256:abcd", extractor: "grobid@0.9.1" },
          },
        ],
      }),
    );
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.selectors[1].end"],
    );
  });

  it("rejects an empty quote and an unknown selector type, reporting every problem", () => {
    const problems = validateLocator(
      validLocator({
        assetId: "",
        selectors: [
          { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: "page=1" },
          { type: "TextQuoteSelector", exact: " " },
          { type: "CssSelector", value: "p" } as never,
        ],
      }),
    );
    assert.deepEqual(problems.map((p) => p.path).sort(), [
      "$.assetId",
      "$.selectors[1].exact",
      "$.selectors[2].type",
    ]);
  });
});

describe("validateLocator per media type", () => {
  function only(conformsTo: string, value: string): unknown {
    return { assetId: "sha256:abcd", selectors: [{ type: "FragmentSelector", conformsTo, value }] };
  }

  it("names one specification per supported media type", () => {
    assert.deepEqual(FRAGMENT_SPEC, {
      pdf: "http://tools.ietf.org/rfc/rfc3778",
      json: "http://tools.ietf.org/rfc/rfc6901",
      csv: "http://tools.ietf.org/rfc/rfc7111",
      text: "http://tools.ietf.org/rfc/rfc5147",
    });
    assert.equal(PDF_FRAGMENT_SPEC, FRAGMENT_SPEC.pdf);
  });

  it("accepts a JSON Pointer into a run output as a structural address", () => {
    for (const value of ["/output/w_tip", "/a~1b/c~0d", ""]) {
      assert.deepEqual(validateLocator(only(FRAGMENT_SPEC.json, value)), [], value);
    }
  });

  it("rejects a malformed JSON Pointer", () => {
    for (const value of ["output/w_tip", "/a~2b", "/a~"]) {
      assert.deepEqual(
        validateLocator(only(FRAGMENT_SPEC.json, value)).map((p) => p.path),
        ["$.selectors[0].value"],
        value,
      );
    }
  });

  it("accepts CSV row, column and cell fragments", () => {
    for (const value of ["row=5", "row=5-7", "col=2-*", "cell=4,1-6,2", "row=2;row=4"]) {
      assert.deepEqual(validateLocator(only(FRAGMENT_SPEC.csv, value)), [], value);
    }
  });

  it("rejects a malformed CSV fragment", () => {
    for (const value of ["row=0", "row=abc", "cell=4", "line=3"]) {
      assert.deepEqual(
        validateLocator(only(FRAGMENT_SPEC.csv, value)).map((p) => p.path),
        ["$.selectors[0].value"],
        value,
      );
    }
  });

  it("accepts plain-text character and line fragments", () => {
    for (const value of ["char=10,40", "line=3,5", "char=7", "line=,9"]) {
      assert.deepEqual(validateLocator(only(FRAGMENT_SPEC.text, value)), [], value);
    }
  });

  it("rejects a malformed plain-text fragment", () => {
    for (const value of ["char=a", "page=3", "line="]) {
      assert.deepEqual(
        validateLocator(only(FRAGMENT_SPEC.text, value)).map((p) => p.path),
        ["$.selectors[0].value"],
        value,
      );
    }
  });

  it("still requires a structural address: a quote alone is not one, whatever the media type", () => {
    const problems = validateLocator({
      assetId: "sha256:abcd",
      selectors: [{ type: "TextQuoteSelector", exact: "37.699112" }],
    });
    assert.deepEqual(
      problems.map((p) => p.path),
      ["$.selectors"],
    );
  });
});

describe("decideLocatorValidity (ADR-0006)", () => {
  const resolved = { attempted: true, assetAvailable: true, structureResolves: true } as const;

  it("is not_run when the check was not attempted", () => {
    const decision = decideLocatorValidity({ ...resolved, attempted: false, quote: "in-region" });
    assert.equal(decision.outcome, "not_run");
  });

  it("is inconclusive when the asset is unavailable", () => {
    const decision = decideLocatorValidity({
      ...resolved,
      assetAvailable: false,
      quote: "in-region",
    });
    assert.equal(decision.outcome, "inconclusive");
  });

  it("fails when the structural address does not resolve, whatever the quote says", () => {
    for (const quote of ["absent", "in-region", "elsewhere", "nowhere"] as const) {
      const decision = decideLocatorValidity({ ...resolved, structureResolves: false, quote });
      assert.equal(decision.outcome, "fail", quote);
    }
  });

  it("passes when the quote is found inside the addressed region", () => {
    assert.equal(decideLocatorValidity({ ...resolved, quote: "in-region" }).outcome, "pass");
  });

  it("fails a misplaced locator: the quote is found with confidence elsewhere", () => {
    const decision = decideLocatorValidity({ ...resolved, quote: "elsewhere" });
    assert.equal(decision.outcome, "fail");
    assert.match(decision.reason, /misplaced/);
  });

  it("is inconclusive, never fail, when the extractor cannot find the quote anywhere", () => {
    const decision = decideLocatorValidity({ ...resolved, quote: "nowhere" });
    assert.equal(decision.outcome, "inconclusive");
    assert.match(decision.reason, /extractor/);
  });

  it("passes on structure alone when no quote was supplied, and records that limitation", () => {
    const decision = decideLocatorValidity({ ...resolved, quote: "absent" });
    assert.equal(decision.outcome, "pass");
    assert.deepEqual(decision.limitations, ["structural only: no quote supplied"]);
  });

  it("is inconclusive, never pass and never fail, when the quote matches more than one place the address cannot choose between", () => {
    const decision = decideLocatorValidity({ ...resolved, quote: "ambiguous" });
    assert.equal(decision.outcome, "inconclusive");
    assert.match(decision.reason, /more than one place/);
  });

  it("an unresolved address still fails when the quote is ambiguous: the address is wrong whatever the quote says", () => {
    const decision = decideLocatorValidity({
      ...resolved,
      structureResolves: false,
      quote: "ambiguous",
    });
    assert.equal(decision.outcome, "fail");
  });

  it("every result carries the version of the quote match it was decided with, in every branch", () => {
    const observations = [
      { ...resolved, attempted: false, quote: "absent" },
      { ...resolved, assetAvailable: false, quote: "absent" },
      { ...resolved, structureResolves: false, quote: "absent" },
      ...(["absent", "in-region", "elsewhere", "nowhere", "ambiguous"] as const).map((quote) => ({
        ...resolved,
        quote,
      })),
    ] as const;
    for (const observation of observations) {
      assert.equal(decideLocatorValidity(observation).quoteMatch, QUOTE_MATCH_VERSION);
    }
  });
});

describe("the quote match (ADR-0006 amendment 2026-12-10)", () => {
  it("does not mind what a quote kept of the end of a line, and never takes one number for another", () => {
    const page = "accord-\ning to the well-known 3/\n4 rule, vitamin B- 12 from 10-20 at −\n5";
    for (const quote of [
      "according to",
      "accord-ing to",
      "accord- ing to",
      "accord-",
      "-ing to",
      "well-known",
      "well- known",
      "3/4 rule",
      "3/ 4 rule",
      "B-12",
      "10-20",
      "10- 20",
      "at −5",
    ])
      assert.equal(countQuoteMatches(page, quote), 1, quote);
    for (const quote of ["1020", "B12", "well known", "34 rule", "at 5"])
      assert.equal(countQuoteMatches(page, quote), 0, quote);
    assert.equal(countQuoteMatches("the mean - which is", "mean which"), 0);
  });

  it("does not mind how a quote writes what is raised", () => {
    const page = "a fall of 107 ml min^−1 (P < 0.002^a) and 10^(−3 m) of 5^2";
    for (const quote of ["ml min−1 (P", "ml min^−1", "ml min⁻¹", "0.002^a)", "10^(−3 m) of", "5² "])
      assert.equal(countQuoteMatches(page, quote), 1, quote);
    assert.equal(countQuoteMatches(page, "0.002)"), 0);
  });

  it("looks for an older quote in the signs as the PDF names them, only when the page does not say it", () => {
    const page = { text: "a slope of −0.37 in 20.37 g", before: ["a slope of 20.37 in 20.37 g"] };
    assert.equal(countQuoteMatches(page, "slope of −0.37"), 1);
    assert.equal(countQuoteMatches(page, "slope of 20.37"), 1);
    assert.equal(countQuoteMatches(page, "20.37"), 1);
    assert.equal(countQuoteMatches(page, "+0.37"), 0);
  });

  it("does not mind the spaces, except between two words or two figures", () => {
    const page =
      "scale as M^(−1/4), whereas lifespan scales close to M^(1/4)[5–9]. A mass of 10 20";
    assert.equal(countQuoteMatches(page, "scale as M −1/4 , whereas lifespan"), 1);
    assert.equal(countQuoteMatches(page, "lifespan scales close to M 1/4 [5–9]. A mass"), 1);
    assert.equal(countQuoteMatches(page, "1020"), 0);
    assert.equal(countQuoteMatches("a mass of 1020", "10 20"), 0);
  });

  it("has a named, versioned threshold; the comparison is exact after normalization", () => {
    assert.equal(QUOTE_MATCH_VERSION, "quote-match@4");
    assert.equal(QUOTE_MATCH_THRESHOLD, 1);
  });

  it("counts the places a quote is found, ignoring runs of whitespace and the Unicode form", () => {
    assert.equal(countQuoteMatches("a b c", "x"), 0);
    assert.equal(countQuoteMatches("the  cat\nsat. The cat", "the cat"), 1);
    assert.equal(countQuoteMatches("the cat and the cat", "the cat"), 2);
    assert.equal(countQuoteMatches("ﬁt \u00a0 fit", "fit"), 2);
    assert.equal(countQuoteMatches("anything", "  "), 0);
  });
});
