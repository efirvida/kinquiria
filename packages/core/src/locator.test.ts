import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator } from "./locator.js";
import {
  decideLocatorValidity,
  FRAGMENT_SPEC,
  PDF_FRAGMENT_SPEC,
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
});
