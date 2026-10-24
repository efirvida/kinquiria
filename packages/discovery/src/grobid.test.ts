import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { grobidReferences, parseGrobidReferences } from "./index.js";

const fixture = readFileSync(
  new URL("../src/grobid-references.fixture.xml", import.meta.url),
  "utf8",
);
const tei = (body: string): string =>
  `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><back><listBibl>${body}</listBibl></back></text></TEI>`;
const pdf = new TextEncoder().encode("%PDF-1.7\nprivate unpublished content");

describe("parseGrobidReferences", () => {
  it("reads the real eight-reference GROBID answer without inventing metadata", () => {
    const refs = parseGrobidReferences(fixture);
    assert.equal(refs.length, 8);
    assert.deepEqual(refs[0], {
      position: 0,
      key: "b0",
      authors: "Anninos, P. and Norman, M. L. and Clarke, D. A.",
      title: "Hierarchical numerical cosmology with hydrodynamics: Methods and code tests",
      year: "1994",
      rawText:
        "P. Anninos, M.L. Norman, and D.A. Clarke, Hierarchical numerical cos- mology with hydrodynamics: Methods and code tests, The Astrophysical Jour- nal, 436 (1994), pp. 11-22.",
    });
    assert.deepEqual(
      refs.map((ref) => ref.position),
      [0, 1, 2, 3, 4, 5, 6, 7],
    );
    assert.ok(refs.every((ref) => ref.rawText.length > 0 && ref.doi === undefined));
    assert.ok(refs.every((ref) => ref.title !== undefined));
    assert.deepEqual(
      refs.map((ref) => ref.year),
      ["1994", "1989", "1985", "1991", undefined, "1980", "1994", "1989"],
    );
    assert.equal(refs[1]?.title, "Local adaptive mesh refinement for shock hydrodynamics");
    assert.equal(refs[4]?.authors, "Frenk, C. and White, S. D. M.");
    assert.equal(refs[5]?.authors, "Hockney, R. W. and Eastwood, J. W.");
  });

  it("handles DOIs in hand-written TEI (the real fixture contains no idno elements)", () => {
    const refs = parseGrobidReferences(
      tei(`
      <biblStruct><idno type="DOI"> 10.1234/ABC </idno><note type="raw_reference"> A   citation </note></biblStruct>
      <biblStruct><idno type="DOI">10.1234/ABC</idno><note type="raw_reference">https://doi.org/10.1234/ABC</note></biblStruct>
      <biblStruct><idno type="DOI">not a doi</idno></biblStruct>
      <biblStruct><idno type="arXiv">10.1234/not-doi</idno></biblStruct>
      <biblStruct><idno type="DOI">10.123/short</idno></biblStruct>
      <biblStruct><idno type="DOI">10.1234567890/long</idno></biblStruct>
      <biblStruct><idno type="DOI">10.1234/has space</idno></biblStruct>
      <biblStruct><idno type="DOI">10.123456789/valid</idno></biblStruct>`),
    );
    assert.equal(refs[0]?.doi, "10.1234/abc");
    assert.equal(refs[0]?.rawText, "A citation doi:10.1234/abc");
    assert.equal(refs[1]?.rawText, "https://doi.org/10.1234/ABC");
    assert.ok(refs.slice(2, 7).every((ref) => ref.doi === undefined && ref.rawText.length > 0));
    assert.equal(refs[7]?.doi, "10.123456789/valid");
    assert.equal(refs[7]?.rawText, "doi:10.123456789/valid");
  });

  it("decodes entities and builds nonempty raw text when notes are absent", () => {
    assert.deepEqual(
      parseGrobidReferences(
        tei(`
      <biblStruct xml:id="a&amp;b"><analytic><title>A &amp; B &lt; C &#x1F680; &#65; &quot;x&quot; &apos;y&apos;</title>
      <author><persName><forename>Ada</forename><surname>O&apos;Neil</surname></persName></author></analytic>
      <monogr><title>Not the article title</title><imprint><date when="2024-01-02"/><date when="1999"/></imprint></monogr></biblStruct>
      <biblStruct/>`),
      ),
      [
        {
          position: 0,
          key: "a&b",
          authors: "O'Neil, A.",
          year: "2024",
          title: "A & B < C 🚀 A \"x\" 'y'",
          rawText: "O'Neil, A. (2024) A & B < C 🚀 A \"x\" 'y'",
        },
        { position: 1, rawText: "reference 2 (no text deposited)" },
      ],
    );
  });

  it("returns no references for empty, HTML, error or malformed input", () => {
    for (const junk of [
      "",
      "error",
      "<html><biblStruct/></html>",
      "<TEI><biblStruct>",
      "<error/>",
    ]) {
      assert.deepEqual(parseGrobidReferences(junk), []);
    }
    assert.deepEqual(parseGrobidReferences(tei("")), []);
  });
});

describe("grobidReferences", () => {
  it("posts the original PDF as input with raw citations enabled at the default endpoint", async () => {
    let calls = 0;
    const result = await grobidReferences(pdf, {
      post: async (url, form) => {
        calls++;
        assert.equal(url, "http://127.0.0.1:8070/api/processReferences");
        assert.deepEqual(form.fields, { includeRawCitations: "1" });
        assert.equal(form.file.field, "input");
        assert.equal(form.file.name, "document.pdf");
        assert.equal(form.file.bytes, pdf);
        return { status: 200, body: fixture };
      },
    });
    assert.deepEqual(result, { status: "ok", references: parseGrobidReferences(fixture) });
    assert.equal(calls, 1);
  });

  it("refuses non-loopback and invalid hosts before inspecting bytes or calling post", async () => {
    let calls = 0;
    const unreadable = new Proxy(pdf, {
      get: () => {
        throw new Error("read PDF");
      },
    });
    for (const baseUrl of [
      "https://example.org",
      "http://localhost.evil",
      "http://192.168.1.2",
      "broken",
      "file://localhost/a",
    ]) {
      const result = await grobidReferences(unreadable, {
        baseUrl,
        post: async () => {
          calls++;
          return { status: 200, body: fixture };
        },
      });
      assert.equal(result.status, "failed");
    }
    assert.equal(calls, 0);
  });

  it("refuses non-PDF and oversized input without posting or exposing contents", async () => {
    let calls = 0;
    const large = new Uint8Array(50 * 1024 * 1024 + 1);
    large.set(pdf);
    for (const bytes of [new TextEncoder().encode("secret"), new Uint8Array(), large]) {
      const result = await grobidReferences(bytes, {
        post: async () => {
          calls++;
          return { status: 200, body: fixture };
        },
      });
      assert.equal(result.status, "failed");
      assert.ok(!JSON.stringify(result).includes("secret"));
    }
    assert.equal(calls, 0);
  });

  it("accepts each loopback host and treats a successful empty answer as ok", async () => {
    for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
      assert.deepEqual(
        await grobidReferences(pdf, {
          baseUrl: `http://${host}:8070/`,
          post: async (url) => {
            assert.equal(url, `http://${host}:8070/api/processReferences`);
            return { status: 200, body: tei("") };
          },
        }),
        { status: "ok", references: [] },
      );
    }
  });

  it("distinguishes unavailable service from HTTP failure without leaking PDF or response data", async () => {
    for (const [status, expected] of [
      [503, "unavailable"],
      [500, "failed"],
    ] as const) {
      const result = await grobidReferences(pdf, {
        post: async () => ({ status, body: "private unpublished content" }),
      });
      assert.deepEqual(result, { status: expected, detail: `HTTP ${status}` });
    }
    const result = await grobidReferences(pdf, {
      post: async () => {
        throw new Error("private unpublished content");
      },
    });
    assert.deepEqual(result, { status: "unavailable", detail: "GROBID request unavailable" });
  });
});
