/**
 * BibTeX adapter — ADR-0005.
 *
 * The adapter is deliberately literal: it keeps each entry's exact raw text and
 * the declared field values, and it never resolves identity. A citekey is an
 * import-scoped alias, so it travels as `key` and nothing else. Anything the
 * parser cannot read becomes a recorded problem, never a thrown error and never
 * a silently dropped entry.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ingestBibtex } from "./bibtex.js";
import { ADAPTER_VERSION, hashText } from "./ingest.js";

const SAMPLE = String.raw`% a comment line outside entries
@comment{ignored entirely}
@string{cs = "Computers & Structures"}

@article{jeon2015,
  author    = {Jeon, H. M. and Lee, Y. and Bathe, K.-J.},
  title     = {A {Hybrid} Finite Element Formulation},
  journal   = cs,
  year      = 2015,
  volume    = {151},
  pages     = {1--14},
  doi       = {10.1016/j.compstruc.2014.12.003},
  keywords  = {finite elements; plates},
  url       = {https://example.org/jeon2015}
}

@inproceedings{smith24,
  author = "Smith, A. and Doe, B.",
  title = "Another " # "Paper",
  booktitle = "Proceedings of Something",
  year = 2024
}
`;

describe("bibtex ingest", () => {
  it("decodes only bounded accents while keeping unknown commands and protective braces", () => {
    for (const [encoded, expected] of [
      [String.raw`{\"u}`, "ü"],
      [String.raw`\"{u}`, "ü"],
      [String.raw`\"u`, "ü"],
      [String.raw`{\'e}`, "é"],
      [String.raw`{\`a}`, "à"],
      [String.raw`{\^o}`, "ô"],
      [String.raw`{\~n}`, "ñ"],
      [String.raw`{\=a}`, "ā"],
      [String.raw`\unknown{token}`, String.raw`\unknown{token}`],
      ["{Hybrid}", "Hybrid"],
      ["``Kleiber's law'' or the `3/4 rule'", "“Kleiber's law” or the ‘3/4 rule’"],
      ["Pages 3--5~kg --- a dogs' tale", "Pages 3–5 kg — a dogs' tale"],
      ["See http://x.edu/~ana/a--b.pdf --- it", "See http://x.edu/~ana/a--b.pdf — it"],
    ]) {
      const raw = `@article{k, title = {${encoded}}, journal = {${encoded}}, publisher = {${encoded}}}`;
      const result = ingestBibtex(raw);
      assert.deepEqual(result.problems, []);
      assert.equal(result.entries.length, 1);
      assert.deepEqual(result.entries[0]?.problems, []);
      assert.equal(result.entries[0]?.raw, raw);
      assert.equal(result.entries[0]?.rawHash, hashText(raw));
      for (const field of ["title", "container", "publisher"] as const) {
        assert.equal(result.entries[0]?.fields[field], expected);
      }
    }
  });

  const result = ingestBibtex(SAMPLE, { inputName: "sample.bib" });

  it("records the format, adapter version and payload hash", () => {
    assert.equal(result.format, "bibtex");
    assert.equal(result.adapterVersion, ADAPTER_VERSION.bibtex);
    assert.equal(result.inputName, "sample.bib");
    assert.equal(result.payloadHash, hashText(SAMPLE));
  });

  it("keeps source order with 0-based positions", () => {
    assert.deepEqual(
      result.entries.map((entry) => [entry.position, entry.key]),
      [
        [0, "jeon2015"],
        [1, "smith24"],
      ],
    );
  });

  it("keeps the exact raw entry text and its hash", () => {
    const first = result.entries[0];
    assert.ok(first);
    assert.ok(first.raw.startsWith("@article{jeon2015,"));
    assert.ok(first.raw.endsWith("}"));
    assert.equal(first.rawHash, hashText(first.raw));
    assert.ok(SAMPLE.includes(first.raw));
  });

  it("expands @string macros, nested braces and bare numbers", () => {
    const jeon = result.entries[0];
    assert.equal(jeon?.fields.title, "A Hybrid Finite Element Formulation");
    assert.equal(jeon?.fields.container, "Computers & Structures");
    assert.equal(jeon?.fields.year, "2015");
    assert.equal(jeon?.fields.volume, "151");
    assert.equal(jeon?.fields.pages, "1--14");
    assert.equal(jeon?.fields.doi, "10.1016/j.compstruc.2014.12.003");
    assert.equal(jeon?.fields.url, "https://example.org/jeon2015");
  });

  it("keeps declared author order and splits the keyword list", () => {
    const jeon = result.entries[0];
    assert.deepEqual(jeon?.fields.authors, ["Jeon, H. M.", "Lee, Y.", "Bathe, K.-J."]);
    assert.deepEqual(jeon?.fields.keywords, ["finite elements", "plates"]);
  });

  it("handles quoted values and # concatenation", () => {
    const smith = result.entries[1];
    assert.equal(smith?.fields.title, "Another Paper");
    assert.deepEqual(smith?.fields.authors, ["Smith, A.", "Doe, B."]);
    assert.equal(smith?.fields.container, "Proceedings of Something");
  });

  it("ignores @comment and @preamble without counting them as entries", () => {
    assert.equal(result.entries.length, 2);
    assert.ok(!result.entries.some((entry) => entry.raw.includes("ignored entirely")));
  });

  it("accepts a non-standard entry type instead of dropping it", () => {
    const result = ingestBibtex("@software{tool2024, title = {A Tool}, year = 2024}");
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]?.fields.entryType, "software");
  });

  it("records a problem for an entry without a key and keeps its position", () => {
    const result = ingestBibtex("@misc{, title = {No key}}");
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]?.key, undefined);
    assert.deepEqual(result.entries[0]?.problems, ["entry has no citation key"]);
  });

  it("records a problem for an empty title but still ingests the entry", () => {
    const result = ingestBibtex("@misc{k1, title = {}, year = 2020}");
    assert.equal(result.entries[0]?.fields.title, undefined);
    assert.deepEqual(result.entries[0]?.problems, ["entry has no title"]);
  });

  it("keeps the entries parsed before a malformed one and records the failure", () => {
    const result = ingestBibtex("@misc{ok, title = {Fine}}\n@article{broken, title = {Lost}");
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]?.key, "ok");
    assert.equal(result.problems.length, 1);
    assert.match(result.problems[0] ?? "", /unterminated entry at offset/);
  });

  it("maps issn, language and note to the descriptor fields the library declares", () => {
    const result = ingestBibtex(
      "@article{k1, title = {T}, issn = {1234-5678}, language = {English}, note = {Preprint, under review}}",
    );
    const fields = result.entries[0]?.fields;
    assert.equal(fields?.issn, "1234-5678");
    assert.equal(fields?.language, "English");
    assert.equal(fields?.comments, "Preprint, under review");
  });

  it("decodes LaTeX logos and protective braces, keeps accents, unknown commands and escaped braces", () => {
    for (const [declared, expected] of [
      [String.raw`The {\TeX}book`, "The TeXbook"],
      [String.raw`{\LaTeX} for {DNA} repair`, "LaTeX for DNA repair"],
      [String.raw`Study of {\"U}ber {DNA}`, "Study of Über DNA"],
      [String.raw`Set \{x\} notation`, String.raw`Set \{x\} notation`],
      [String.raw`{\unknown{token}} kept`, String.raw`\unknown{token} kept`],
    ]) {
      const raw = `@article{k, title = {${declared}}, journal = {${declared}}}`;
      const result = ingestBibtex(raw);
      assert.deepEqual(result.entries[0]?.problems, [], raw);
      assert.equal(result.entries[0]?.fields.title, expected, raw);
      assert.equal(result.entries[0]?.fields.container, expected, raw);
    }
  });

  it("returns an empty result for text with no entries", () => {
    const result = ingestBibtex("% nothing here\n");
    assert.deepEqual(result.entries, []);
    assert.deepEqual(result.problems, []);
  });
});
