import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  ASSET_MEDIA_TYPE,
  detectMediaType,
  extractText,
  sha256Bytes,
  validateAssetRecord,
} from "./index.js";

const MEDIA_TYPE = "application/x-elsevier-fulltext+xml";
const fixture = readFileSync(
  new URL("../../discovery/src/elsevier-real.fixture.xml", import.meta.url),
);

function extracted(data = fixture) {
  const result = extractText(MEDIA_TYPE, data);
  assert.equal(result.status, "extracted");
  if (result.status !== "extracted") throw new Error("unreachable");
  return result;
}

describe("Elsevier structured full text", () => {
  it("detects the real root with and without an XML declaration and accepts the asset media type", () => {
    assert.equal(ASSET_MEDIA_TYPE.elsevierXml, MEDIA_TYPE);
    assert.equal(detectMediaType(fixture), MEDIA_TYPE);
    assert.equal(
      detectMediaType(Buffer.concat([Buffer.from('<?xml version="1.0"?>\n'), fixture])),
      MEDIA_TYPE,
    );
    const problems = validateAssetRecord({
      recordVersion: "library-record.v1",
      id: "A-0001",
      sourceVersionId: "V-0001",
      mediaType: MEDIA_TYPE,
      byteHash: sha256Bytes(fixture),
      provenance: { importId: "import:elsevier", origin: "fixture" },
    });
    assert.deepEqual(problems, []);
  });

  it("extracts the real title, abstract, section headings and nested paragraph with exact ranges", () => {
    const result = extracted();
    assert.equal(result.extractor, "elsevier-xml@2");
    assert.equal(result.textHash, sha256Bytes(Buffer.from(result.text)));
    assert.deepEqual(
      result.blocks.filter((b) => b.kind === "title").map((b) => b.text),
      [
        "GROMACS: High performance molecular simulations through multi-level parallelism from laptops to supercomputers",
      ],
    );
    assert.equal(result.blocks.filter((b) => b.kind === "abstract").length, 1);
    assert.match(
      result.blocks.find((b) => b.kind === "abstract")?.text ?? "",
      /^GROMACS is one of the most widely used/,
    );
    assert.deepEqual(
      result.blocks.filter((b) => b.kind === "heading").map((b) => [b.section, b.text]),
      [
        ["Motivation and significance", "Motivation and significance"],
        ["Simulation capabilities", "Simulation capabilities"],
        ["Software functionalities", "Software functionalities"],
        [
          "Software functionalities > A parallel analysis framework",
          "A parallel analysis framework",
        ],
        ["Software functionalities > New simulation features", "New simulation features"],
      ],
    );
    const nested = result.blocks.find(
      (b) => b.kind === "paragraph" && b.text.startsWith("A new C++ framework"),
    );
    assert.equal(nested?.section, "Software functionalities > A parallel analysis framework");
    assert.match(nested?.text ?? "", /Python bindings\.$/);
    for (const block of result.blocks)
      assert.equal(result.text.slice(block.start, block.end), block.text);
    assert.equal(extracted().text, result.text);
    assert.doesNotMatch(result.text, /References|GROMACS 4\.5: a high-throughput/);
  });

  it("keeps the formulas, tables, captions and references apart from the prose around them", () => {
    const source = fixture.toString().replace(
      "</ce:sections>",
      `<ce:section><ce:section-title>Exclusions</ce:section-title>
      <ce:para>Before 10<ce:sup>−3</ce:sup> after.</ce:para>
      <ce:table><ce:label>Table 1</ce:label><ce:caption><ce:simple-para>Limits.</ce:simple-para></ce:caption><tgroup><tbody><row><entry>Steel</entry><entry>1.2</entry></row></tbody></tgroup></ce:table>
      <ce:figure><ce:label>Fig. 1</ce:label><ce:caption><ce:simple-para>Life.</ce:simple-para></ce:caption></ce:figure>
      <ce:display><ce:formula>a = b</ce:formula></ce:display>
      <ce:bibliography><ce:section-title>References</ce:section-title><ce:bibliography-sec><ce:bib-reference><ce:label>[1]</ce:label><sb:reference><ce:surname>Doe</ce:surname><sb:maintitle>Joints</sb:maintitle><sb:date>2020</sb:date></sb:reference></ce:bib-reference></ce:bibliography-sec></ce:bibliography>
      </ce:section></ce:sections>`,
    );
    const result = extracted(Buffer.from(source));
    assert.deepEqual(
      result.blocks.slice(-7).map(({ kind, text }) => [kind, text]),
      [
        ["heading", "Exclusions"],
        ["paragraph", "Before 10^−3 after."],
        ["table", "Table 1 Limits.\nSteel\t1.2"],
        ["figure", "Fig. 1 Life."],
        ["formula", "a = b"],
        ["heading", "References"],
        ["paragraph", "[1] Doe Joints 2020"],
      ],
    );
    for (const block of result.blocks)
      assert.equal(result.text.slice(block.start, block.end), block.text);
  });

  it("refuses unrelated XML and malformed Elsevier XML", () => {
    for (const source of [
      "<article/>",
      fixture.toString().replace("</ce:para>", "</broken>"),
      fixture.toString().slice(0, -80),
    ]) {
      assert.equal(extractText(MEDIA_TYPE, Buffer.from(source)).status, "not_extracted");
    }
  });
});
