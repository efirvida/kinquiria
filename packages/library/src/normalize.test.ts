/**
 * Bibliographic normalization — ARCHITECTURE.md §22.2.2 step 2, ADR-0005.
 *
 * Normalization produces a COMPARABLE representation without destroying the
 * raw value, and never decides identity: a normalized title key is not proof
 * that two works are the same, and a normalized name key is not proof that two
 * people are. Every rule is named and versioned so a stored hash or decision
 * can say which rule produced it.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NORMALIZATION_VERSION,
  normalizeIdentifier,
  normalizeTitle,
  normalizeYear,
  parsePersonName,
  personNameKey,
  titleKey,
} from "./normalize.js";
import { BIBLIOGRAPHIC_ID_SCHEME } from "./records.js";

describe("normalization contract", () => {
  it("names the version of the rules", () => {
    assert.equal(NORMALIZATION_VERSION, "biblio-normalize.v2");
  });

  it("keeps the raw value and names the rule that produced the normalized one", () => {
    const doi = normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.doi, "https://doi.org/10.1000/ABC");
    assert.deepEqual(doi, {
      raw: "https://doi.org/10.1000/ABC",
      value: "10.1000/abc",
      rule: "doi.casefold",
    });
  });
});

describe("doi", () => {
  it("accepts a resolver URL, a doi: prefix and a bare doi", () => {
    const scheme = BIBLIOGRAPHIC_ID_SCHEME.doi;
    assert.equal(normalizeIdentifier(scheme, "https://doi.org/10.1000/ABC")?.value, "10.1000/abc");
    assert.equal(
      normalizeIdentifier(scheme, "http://dx.doi.org/10.1000/ABC")?.value,
      "10.1000/abc",
    );
    assert.equal(normalizeIdentifier(scheme, "doi:10.1000/ABC")?.value, "10.1000/abc");
    assert.equal(normalizeIdentifier(scheme, "  10.1000/ABC  ")?.value, "10.1000/abc");
  });

  it("strips a trailing period or comma that belongs to the sentence", () => {
    const scheme = BIBLIOGRAPHIC_ID_SCHEME.doi;
    assert.equal(normalizeIdentifier(scheme, "10.1000/abc.")?.value, "10.1000/abc");
    assert.equal(normalizeIdentifier(scheme, "10.1000/abc,")?.value, "10.1000/abc");
  });

  it("rejects a value that is not a doi instead of guessing", () => {
    const scheme = BIBLIOGRAPHIC_ID_SCHEME.doi;
    assert.equal(normalizeIdentifier(scheme, "not-a-doi"), undefined);
    assert.equal(normalizeIdentifier(scheme, "10.1000"), undefined);
    assert.equal(normalizeIdentifier(scheme, "   "), undefined);
  });
});

describe("arxiv", () => {
  it("drops the scheme prefix and the submission version", () => {
    const scheme = BIBLIOGRAPHIC_ID_SCHEME.arxiv;
    assert.equal(normalizeIdentifier(scheme, "arXiv:2401.00001v2")?.value, "2401.00001");
    assert.equal(
      normalizeIdentifier(scheme, "https://arxiv.org/abs/2401.00001")?.value,
      "2401.00001",
    );
    assert.equal(normalizeIdentifier(scheme, "2401.00001")?.value, "2401.00001");
  });

  it("accepts an old-style identifier", () => {
    assert.equal(
      normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.arxiv, "hep-th/9901001v3")?.value,
      "hep-th/9901001",
    );
  });

  it("rejects text that is not an arxiv identifier", () => {
    assert.equal(normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.arxiv, " preprint "), undefined);
  });
});

describe("orcid", () => {
  it("hyphenates the digits and upper-cases the check digit", () => {
    const scheme = BIBLIOGRAPHIC_ID_SCHEME.orcid;
    assert.equal(normalizeIdentifier(scheme, "0000000218250097")?.value, "0000-0002-1825-0097");
    assert.equal(
      normalizeIdentifier(scheme, "https://orcid.org/0000-0002-1825-0097")?.value,
      "0000-0002-1825-0097",
    );
    assert.equal(normalizeIdentifier(scheme, "0000-0002-1694-233X")?.value, "0000-0002-1694-233X");
  });

  it("rejects an identifier whose check digit does not match", () => {
    assert.equal(
      normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.orcid, "0000-0002-1825-0098"),
      undefined,
    );
  });
});

describe("isbn and pmid", () => {
  it("keeps isbn digits with the X check digit, without inventing a 13-digit form", () => {
    const scheme = BIBLIOGRAPHIC_ID_SCHEME.isbn;
    assert.equal(normalizeIdentifier(scheme, "978-3-16-148410-0")?.value, "9783161484100");
    assert.equal(normalizeIdentifier(scheme, "3 16 148410 X")?.value, "316148410x");
  });

  it("rejects an isbn of the wrong length", () => {
    assert.equal(normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.isbn, "12345"), undefined);
  });

  it("upper-cases a pmcid and keeps a pmid numeric", () => {
    assert.equal(normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.pmcid, "pmc12345")?.value, "PMC12345");
    assert.equal(normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.pmid, " 12345 ")?.value, "12345");
    assert.equal(normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.pmid, "abc"), undefined);
  });
});

describe("url", () => {
  it("lower-cases scheme and host, drops the default port and the fragment", () => {
    assert.equal(
      normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.url, "HTTPS://Example.COM:443/Path/?b=2#frag")
        ?.value,
      "https://example.com/Path/?b=2",
    );
  });

  it("keeps a non-default port and rejects what is not a url", () => {
    assert.equal(
      normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.url, "http://example.com:8080/x")?.value,
      "http://example.com:8080/x",
    );
    assert.equal(normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.url, "example.com"), undefined);
  });

  it("keeps an openalex identifier trimmed and upper-case", () => {
    assert.equal(
      normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.openalex, " w2741809807 ")?.value,
      "W2741809807",
    );
  });

  it("returns undefined for the generic scheme, which has no rule", () => {
    assert.equal(normalizeIdentifier(BIBLIOGRAPHIC_ID_SCHEME.other, "whatever"), undefined);
  });
});

describe("titles", () => {
  it("collapses whitespace and trims, keeping case and diacritics", () => {
    assert.equal(normalizeTitle("  A  Hybrid \n Formulation. "), "A Hybrid Formulation.");
    assert.equal(normalizeTitle("Análisis   de  placas"), "Análisis de placas");
  });

  it("builds a comparison key that folds case, diacritics, punctuation and hyphenation", () => {
    const expected = titleKey("A hybrid finite element formulation");
    assert.equal(titleKey("A Hybrid Finite-Element Formulation."), expected);
    assert.equal(titleKey("Á HYBRID FINITE ELEMENT FORMULATION"), expected);
    assert.equal(titleKey("  a hybrid  finite element formulation  "), expected);
  });

  it("keeps different titles different", () => {
    assert.notEqual(
      titleKey("A hybrid finite element formulation"),
      titleKey("A mixed formulation"),
    );
  });
});

describe("person names", () => {
  it("honors grouped family names and literal corporate names", () => {
    assert.deepEqual(parsePersonName("{Anderson, Jr}, John D.", true), {
      family: "Anderson, Jr",
      given: "John D.",
    });
    assert.deepEqual(parsePersonName("{Research and Development, Inc.}", true), {
      family: "Research and Development, Inc.",
    });
    assert.equal(personNameKey("{Anderson, Jr}, John D.", true), "anderson, jr|jd");
    assert.equal(
      personNameKey("{Research and Development, Inc.}", true),
      "research and development, inc.|",
    );
  });

  it("splits family and given names from a comma form or a trailing family name", () => {
    assert.deepEqual(parsePersonName("Jeon, H. M."), { family: "Jeon", given: "H. M." });
    assert.deepEqual(parsePersonName("H. M. Jeon"), { family: "Jeon", given: "H. M." });
    assert.deepEqual(parsePersonName("van der Berg, Jan"), {
      family: "van der Berg",
      given: "Jan",
    });
  });

  it("keeps a single token as a family name and rejects an empty name", () => {
    assert.deepEqual(parsePersonName("Jeon"), { family: "Jeon" });
    assert.deepEqual(parsePersonName("   "), {});
  });

  it("builds a comparison key from family name plus initials, never from the full given name", () => {
    const expected = personNameKey("Jeon, Hyun-Min");
    assert.equal(personNameKey("H. M. Jeon"), expected);
    assert.equal(personNameKey("hyun-min jeon"), expected);
    assert.equal(personNameKey("Jeon, H.M."), expected);
  });

  it("keeps different family names different even with equal initials", () => {
    assert.notEqual(personNameKey("Jeon, H. M."), personNameKey("Jeong, H. M."));
  });
});

describe("years", () => {
  it("takes the year from an ISO date or a bare year", () => {
    assert.equal(normalizeYear("2015"), 2015);
    assert.equal(normalizeYear("2015-03-01"), 2015);
    assert.equal(normalizeYear(" 2015 "), 2015);
  });

  it("refuses an ambiguous or non-ISO date instead of guessing", () => {
    assert.equal(normalizeYear("March 2015"), undefined);
    assert.equal(normalizeYear("15"), undefined);
    assert.equal(normalizeYear("2015-ish"), undefined);
  });
});
