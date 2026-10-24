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
    assert.equal(result.extractor, "elsevier-xml@1");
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

  it("skips bibliography, tables, figures and formulas without dropping surrounding prose", () => {
    const source = fixture.toString().replace(
      "</ce:sections>",
      `<ce:section><ce:section-title>Exclusions</ce:section-title>
      <ce:para>Before <ce:inline-formula>FORMULA</ce:inline-formula> after.</ce:para>
      <ce:table><ce:para>TABLE</ce:para></ce:table>
      <ce:figure><ce:para>FIGURE</ce:para></ce:figure>
      <ce:display><ce:para>DISPLAY</ce:para></ce:display>
      <ce:bibliography><ce:section-title>References</ce:section-title><ce:para>REFERENCE</ce:para></ce:bibliography>
      </ce:section></ce:sections>`,
    );
    const result = extracted(Buffer.from(source));
    assert.match(result.text, /Before after\./);
    assert.doesNotMatch(result.text, /FORMULA|TABLE|FIGURE|DISPLAY|REFERENCE|References/);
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
