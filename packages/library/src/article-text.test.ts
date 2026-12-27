import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ASSET_MEDIA_TYPE } from "./records.js";
import { chunkExtracted } from "./retrieval-chunks.js";
import { extractText, extractTextWith, newerExtractorId } from "./text.js";

const read = (mediaType: string, source: string) => {
  const result = extractText(mediaType, Buffer.from(source));
  assert.equal(result.status, "extracted");
  if (result.status !== "extracted") throw new Error("unreachable");
  for (const block of result.blocks)
    assert.equal(result.text.slice(block.start, block.end), block.text);
  return result;
};
const said = (result: ReturnType<typeof read>) =>
  result.blocks.map(({ kind, section, text }) => [kind, section, text]);

const JATS = `<article><front><article-meta><title-group><article-title>Limits of joints</article-title></title-group>
<abstract><title>Summary</title><p>At 10<sup>7</sup> cycles.</p></abstract></article-meta></front>
<body><sec><title>Results</title>
<p>The limit is 8.7 × 10<sup>−12</sup> m s<sup>−1</sup> on the 25<sup>th</sup> day,<sup><xref rid="b1">1</xref></sup> with
<inline-formula><alternatives><tex-math><![CDATA[\\documentclass{x}\\begin{document}$$a<b$$\\end{document}]]></tex-math><mml:math><mml:msup><mml:mi>M</mml:mi><mml:mn>0.75</mml:mn></mml:msup><mml:mo>=</mml:mo><mml:mfrac><mml:mi>a</mml:mi><mml:mrow><mml:mi>b</mml:mi><mml:mo>+</mml:mo><mml:mn>1</mml:mn></mml:mrow></mml:mfrac></mml:math></alternatives></inline-formula>.
<table-wrap><label>Table 1</label><caption><title>Limits.</title><p>In MPa.</p></caption><table><thead><tr><th>Joint</th><th>Limit</th></tr></thead><tbody><tr><td>Steel</td><td>12.5</td></tr><tr><td>GFRP</td><td>7<sup>a</sup></td></tr></tbody></table><table-wrap-foot><fn><p>dropped</p></fn><p>R = 0.1</p></table-wrap-foot></table-wrap></p>
<fig><label>Figure 2</label><caption><p>Life of a joint.</p></caption><graphic/></fig>
<disp-formula><tex-math>$$N = C S^{-m}$$</tex-math><label>(1)</label></disp-formula>
</sec></body><back><ref-list><title>Literature</title>
<ref id="b1"><label>1.</label><mixed-citation>Doe J. <italic>Glued joints</italic>. 2020.</mixed-citation></ref>
<ref id="b2"><element-citation><person-group><name><surname>Roe</surname><given-names>A</given-names></name></person-group><article-title>Mesh size</article-title><year>2018</year></element-citation></ref>
</ref-list></back></article>`;

describe("the text of an article in JATS", () => {
  const result = read(ASSET_MEDIA_TYPE.jats, JATS);

  it("keeps exponents, formulas, tables, captions and the list of references", () => {
    assert.deepEqual(said(result), [
      ["title", "", "Limits of joints"],
      ["abstract", "Abstract", "At 10^7 cycles."],
      ["heading", "Results", "Results"],
      [
        "paragraph",
        "Results",
        "The limit is 8.7 × 10^−12 m s^−1 on the 25th day,[1] with M^0.75 = a/(b + 1) .",
      ],
      [
        "table",
        "Results",
        "Table 1 Limits. In MPa.\nJoint\tLimit\nSteel\t12.5\nGFRP\t7^a\nR = 0.1",
      ],
      ["figure", "Results", "Figure 2 Life of a joint."],
      ["formula", "Results", "N = C S^{-m} (1)"],
      ["heading", "References", "References"],
      ["paragraph", "References", "[1] Doe J. Glued joints. 2020."],
      ["paragraph", "References", "Roe A Mesh size 2018"],
    ]);
  });

  it("gives the references to the search as references, and the table as a table", () => {
    const kinds = chunkExtracted({ sourceId: "S-0001", extracted: result }).map(({ kind }) => kind);
    assert.ok(kinds.includes("table"));
    assert.equal(kinds.at(-1), "reference");
  });

  it("reads what the version before made as that one did, and says which one is newer", () => {
    const first = extractTextWith("jats-text@1", ASSET_MEDIA_TYPE.jats, Buffer.from(JATS));
    assert.equal(first.status === "extracted" && first.text.includes("At 107 cycles."), true);
    assert.equal(first.status === "extracted" && first.text.includes("Doe"), false);
    assert.equal(newerExtractorId("jats-text@1"), result.extractor);
    assert.equal(newerExtractorId(result.extractor), undefined);
    assert.equal(newerExtractorId("someone-else@1"), undefined);
  });
});

describe("the text of a page", () => {
  it("tells an exponent from its number, a link from a power, and a cell from the next", () => {
    const page = `<h1>Joints</h1><h2>Results</h2><p>At 10<sup>7</sup> cycles &amp; more<sup><a href="#1">3</a></sup>,<a href="#2"><sup>4</sup></a>
      <math><semantics><msqrt><mi>x</mi></msqrt><annotation>\\sqrt{x}</annotation></semantics></math></p>
      <table><caption>Table 1. Limits</caption><tr><th>Joint</th><th>Limit</th></tr><tr><td>Steel</td><td>1.2</td></tr></table>
      <table><tr><td><h2>Discussion</h2><p>Placed by a table.</p></td></tr></table>`;
    assert.deepEqual(said(read(ASSET_MEDIA_TYPE.html, page)), [
      ["heading", "", "Joints"],
      ["heading", "Results", "Results"],
      ["paragraph", "Results", "At 10^7 cycles & more[3],[4] √(x)"],
      ["table", "Results", "Table 1. Limits\nJoint\tLimit\nSteel\t1.2"],
      ["heading", "Discussion", "Discussion"],
      ["paragraph", "Discussion", "Placed by a table."],
    ]);
  });
});

describe("the text that GROBID gives", () => {
  it("has the list of references at the end, each with its year", () => {
    const tei = `<TEI><text><body><div><head>Results</head><p>Joints last long enough here.</p></div></body>
      <back><listBibl><biblStruct><analytic><title>Glued joints</title><author><persName><surname>Doe</surname></persName></author></analytic><monogr><imprint><date type="published" when="2020-01"/></imprint></monogr></biblStruct></listBibl></back></text></TEI>`;
    assert.deepEqual(said(read(ASSET_MEDIA_TYPE.tei, tei)).at(-1), [
      "paragraph",
      "References",
      "[1] Glued joints Doe 2020",
    ]);
  });
});
